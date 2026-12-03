// Panneau de l'assistant IA : discussion, réglages (clé API, modèle), mémoire des préférences.

import { useEffect, useRef, useState } from 'react';
import { Brain, Loader2, RotateCcw, Send, Settings, Sparkles, Square, Trash2, Wrench, X } from 'lucide-react';
import { MODELS, newConversation, saveSettings, send, stop, undoAssistant, useAI, type Effort } from '../ai/assistant';
import { clearMemory, removeMemory, useMemory } from '../ai/memory';
import { useEditor } from '../state/store';
import { Row, Segmented, Select } from './controls';
import { storedHere } from '../platform';

const SUGGESTIONS = [
  'Coupe les silences de ma vidéo face caméra',
  'Ajoute un titre animé au début avec le nom de mon vlog',
  'Donne un look cinéma à tout le montage',
  'Cale les coupes sur le rythme de la musique',
  'Passe le montage en vertical pour TikTok, avec fond flou',
  "Explique-moi ce qu'est un J-cut et fais-en un",
];

/** Mise en forme minimale : **gras** et retours à la ligne. */
function Rich({ text }: { text: string }) {
  return (
    <>
      {text.split('\n').map((line, i) => (
        <p key={i}>
          {line.split(/(\*\*[^*]+\*\*)/g).map((part, k) => (part.startsWith('**') && part.endsWith('**') ? <strong key={k}>{part.slice(2, -2)}</strong> : part))}
        </p>
      ))}
    </>
  );
}

function SettingsView({ onClose }: { onClose: () => void }) {
  const settings = useAI((s) => s.settings);
  const notes = useMemory((s) => s.notes);
  const [key, setKey] = useState(settings.apiKey);
  return (
    <div className="ai-settings">
      <h4>Connexion à Claude</h4>
      <p className="hint">
        L'assistant utilise l'API d'Anthropic avec <strong>ta propre clé</strong>. Elle se crée sur <strong>console.anthropic.com</strong> → « API Keys ».
        L'API est facturée à l'usage, séparément de l'abonnement claude.ai (certains abonnements Max incluent des crédits API à réclamer dans les réglages de facturation de claude.ai).
      </p>
      <p className="hint">Ta clé reste {storedHere} et n'est envoyée qu'à Anthropic. Ne la partage pas : tes amis doivent utiliser la leur.</p>
      <input className="text-input" type="password" placeholder="sk-ant-…" value={key} onChange={(e) => setKey(e.target.value)} autoComplete="off" />
      <button className="btn primary full" onClick={() => { saveSettings({ apiKey: key.trim() }); onClose(); }} disabled={!key.trim()}>
        Enregistrer la clé
      </button>
      <Row label="Modèle">
        <Select value={settings.model} options={MODELS.map((m) => ({ value: m.id, label: m.label }))} onChange={(v) => saveSettings({ model: v })} />
      </Row>
      <Row label="Réflexion">
        <Segmented
          value={settings.effort}
          options={[{ value: 'low', label: 'Rapide' }, { value: 'medium', label: 'Normale' }, { value: 'high', label: 'Approfondie' }]}
          onChange={(v: Effort) => saveSettings({ effort: v })}
        />
      </Row>
      <h4><Brain size={14} /> Ce que l'assistant a retenu de toi</h4>
      {notes.length === 0 ? (
        <p className="hint">Rien pour l'instant. Dis-lui par exemple « retiens que mes sous-titres sont toujours en jaune » : il s'en souviendra la prochaine fois.</p>
      ) : (
        <ul className="memory-list">
          {notes.map((n, i) => (
            <li key={i}>
              <span>{n}</span>
              <button className="icon-btn tiny danger" onClick={() => removeMemory(i)} title="Oublier"><Trash2 size={12} /></button>
            </li>
          ))}
        </ul>
      )}
      {notes.length > 0 && <button className="btn ghost full" onClick={clearMemory}>Tout oublier</button>}
      {settings.apiKey && <button className="btn ghost full" onClick={onClose}>Retour à la discussion</button>}
    </div>
  );
}

export function AssistantPanel() {
  const items = useAI((s) => s.items);
  const running = useAI((s) => s.running);
  const settings = useAI((s) => s.settings);
  const [showSettings, setShowSettings] = useState(!settings.apiKey);
  const [text, setText] = useState('');
  const list = useRef<HTMLDivElement>(null);

  useEffect(() => {
    list.current?.scrollTo({ top: list.current.scrollHeight });
  }, [items]);

  const submit = (t = text) => {
    if (!t.trim() || running) return;
    setText('');
    send(t.trim());
  };

  const modelName = MODELS.find((m) => m.id === settings.model)?.label.split(' —')[0] ?? settings.model;

  return (
    <aside className="assistant">
      <div className="ai-head">
        <Sparkles size={16} className="ai-icon" />
        <div className="ai-title">
          <strong>Assistant IA</strong>
          <small>{modelName}</small>
        </div>
        <button className="icon-btn" title="Nouvelle conversation" onClick={newConversation} disabled={running}><RotateCcw size={15} /></button>
        <button className={`icon-btn ${showSettings ? 'active' : ''}`} title="Réglages" onClick={() => setShowSettings(!showSettings)}><Settings size={15} /></button>
        <button className="icon-btn" title="Fermer" onClick={() => useEditor.setState({ assistantOpen: false })}><X size={16} /></button>
      </div>
      {showSettings ? (
        <SettingsView onClose={() => setShowSettings(false)} />
      ) : (
        <>
          <div className="ai-list" ref={list}>
            {items.length === 0 && (
              <div className="ai-empty">
                <p>Dis-moi ce que tu veux faire, je m'occupe du montage. Par exemple :</p>
                {SUGGESTIONS.map((s) => (
                  <button key={s} className="ai-suggest" onClick={() => submit(s)}>{s}</button>
                ))}
              </div>
            )}
            {items.map((it, i) => {
              if (it.kind === 'user') return <div key={i} className="ai-msg user">{it.text}</div>;
              if (it.kind === 'assistant') return <div key={i} className="ai-msg bot"><Rich text={it.text} /></div>;
              if (it.kind === 'tool')
                return (
                  <div key={i} className={`ai-tool ${it.error ? 'err' : ''}`} title={it.error}>
                    <Wrench size={11} /> {it.label}{it.error ? ` — ${it.error.slice(0, 80)}` : ''}
                  </div>
                );
              if (it.kind === 'error') return <div key={i} className="ai-msg error">{it.text}</div>;
              return (
                <button key={i} className="ai-undo" disabled={it.undone} onClick={() => undoAssistant(i)}>
                  <RotateCcw size={12} /> {it.undone ? 'Modifications annulées' : "Annuler les modifications de l'IA"}
                </button>
              );
            })}
            {running && (
              <div className="ai-thinking">
                <Loader2 size={14} className="spin" /> Je travaille sur ton montage…
              </div>
            )}
          </div>
          <div className="ai-input">
            <textarea
              rows={2}
              value={text}
              placeholder="Ex. : ajoute des sous-titres jaunes, coupe les blancs, mets une transition zoom entre chaque plan…"
              onChange={(e) => setText(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && !e.shiftKey) {
                  e.preventDefault();
                  submit();
                }
              }}
            />
            {running ? (
              <button className="btn danger" onClick={stop} title="Arrêter"><Square size={14} /></button>
            ) : (
              <button className="btn primary" onClick={() => submit()} disabled={!text.trim()} title="Envoyer (Entrée)"><Send size={15} /></button>
            )}
          </div>
        </>
      )}
    </aside>
  );
}
