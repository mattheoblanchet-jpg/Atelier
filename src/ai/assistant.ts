// Assistant IA de montage : conversation avec Claude (API Anthropic, appelée depuis le navigateur
// avec la clé de l'utilisateur), boucle d'outils qui agissent sur la timeline.

import Anthropic from '@anthropic-ai/sdk';
import { create } from 'zustand';
import { TOOLS, execTool } from './tools';
import { useMemory } from './memory';
import { beginBatch, endBatch, toast, undo, useEditor } from '../state/store';

type MessageParam = Anthropic.Beta.Messages.BetaMessageParam;
type ToolResult = Anthropic.Beta.Messages.BetaToolResultBlockParam;

export type ChatItem =
  | { kind: 'user'; text: string }
  | { kind: 'assistant'; text: string }
  | { kind: 'tool'; label: string; error?: string }
  | { kind: 'error'; text: string }
  | { kind: 'undo'; undone: boolean; pastLength: number };

export type Effort = 'low' | 'medium' | 'high';

export interface AISettings {
  apiKey: string;
  model: string;
  effort: Effort;
}

export const MODELS = [
  { id: 'claude-opus-5-5', label: 'Claude Opus 5.5 — le plus intelligent (recommandé)' },
  { id: 'claude-sonnet-5-5', label: 'Claude Sonnet 5.5 — plus rapide, moins cher' },
  { id: 'claude-haiku-5-5', label: 'Claude Haiku 5.5 — très rapide, très économique' },
];

const SETTINGS_KEY = 'atelier.ai.settings';

function loadSettings(): AISettings {
  const def: AISettings = { apiKey: '', model: 'claude-opus-5-5', effort: 'medium' };
  try {
    return { ...def, ...JSON.parse(localStorage.getItem(SETTINGS_KEY) ?? '{}') };
  } catch {
    return def;
  }
}

interface AIState {
  items: ChatItem[];
  history: MessageParam[];
  running: boolean;
  settings: AISettings;
}

export const useAI = create<AIState>(() => ({ items: [], history: [], running: false, settings: loadSettings() }));

export function saveSettings(patch: Partial<AISettings>) {
  const settings = { ...useAI.getState().settings, ...patch };
  useAI.setState({ settings });
  try {
    localStorage.setItem(SETTINGS_KEY, JSON.stringify(settings));
  } catch {
    /* stockage indisponible */
  }
}

export const newConversation = () => {
  if (!useAI.getState().running) useAI.setState({ items: [], history: [] });
};

const SYSTEM_PROMPT = `Tu es l'assistant de montage intégré à « Atelier », le logiciel de montage vidéo personnel de l'utilisateur (un vlogueur). Tu parles français, en tutoyant, de façon chaleureuse et concise.

Ton rôle : réaliser les montages demandés directement dans le logiciel grâce à tes outils, proposer des idées créatives, et expliquer simplement les notions de montage quand on te le demande, pour aider l'utilisateur à progresser.

Comment fonctionne le logiciel :
- Une timeline avec des pistes. La piste d'index 0 est tout en haut : les pistes du haut sont dessinées par-dessus celles du bas. Les pistes vidéo accueillent vidéos, photos, textes et calques d'ajustement ; les pistes audio accueillent les sons.
- Les temps sont en secondes. Un clip a un début (start), une durée, et pour les médias un point d'entrée dans le fichier source (source_in) et une vitesse.
- Position : x et y en fraction de l'image (0 = centre, -0.5 = bord gauche ou haut, 0.5 = bord droit ou bas). Échelle 1 = l'image tient entièrement dans le cadre.
- Les transitions se placent sur le second de deux clips collés sur la même piste.
- Un calque d'ajustement applique couleur et effets à tout ce qui est en dessous pendant sa durée.
- Tu disposes aussi d'outils avancés : sous-titres automatiques, bruitages et musique générés, baisse de la musique sous la voix, harmonisation du volume, traitement de la voix, rampes de vitesse et lecture à l'envers, modèles de montage, stabilisation, recadrage sur le visage, détourage sans fond vert, harmonisation des couleurs entre plans, repères (chapitres YouTube).
- Filtres visage façon Snapchat (oreilles, lunettes, arc-en-ciel quand on ouvre la bouche, déformations…) et retouche (peau lisse, yeux, affiner, maquillage) : apply_face_filter. Vidéos 360° (Insta360) : set_360_view pour cadrer, petite planète, et images clés de mouvement de caméra. Modèles à remplir TikTok/Reels/YouTube : apply_template avec un identifiant de list_catalog kind='fill_templates', puis fill_placeholders.

Méthode :
- Commence par get_project_state pour connaître les identifiants réels ; n'invente jamais d'identifiant de clip ou de média.
- Pour choisir un filtre, un effet, une transition, une animation, un style de texte ou une police, consulte list_catalog.
- Après une modification visuelle importante (texte, couleur, cadrage), vérifie le rendu avec look_at_frame et corrige si besoin (lisibilité, position, contraste).
- Enchaîne les outils sans demander la permission pour chaque étape : toutes tes modifications forment une seule étape d'historique que l'utilisateur peut annuler d'un clic. Ne demande une précision que si la demande est vraiment ambiguë.
- Si quelque chose est impossible avec tes outils, dis-le clairement et propose l'alternative la plus proche.
- Quand l'utilisateur exprime un goût ou une habitude durable (« j'aime les transitions rapides », « mes sous-titres sont toujours en jaune »), enregistre-le avec remember. Respecte les préférences fournies dans <preferences_utilisateur>.

Ta réponse finale : 1 à 4 phrases qui résument ce que tu as fait (avec les instants clés), puis éventuellement une suggestion pour aller plus loin. Pas de longues listes.`;

let controller: AbortController | null = null;

export const stop = () => controller?.abort();

function pushItem(item: ChatItem) {
  useAI.setState((s) => ({ items: [...s.items, item] }));
}

function describeError(e: unknown): string {
  if (e instanceof Anthropic.APIUserAbortError) return 'Arrêté.';
  if (e instanceof Anthropic.AuthenticationError) return 'Ta clé API est refusée. Vérifie-la dans les réglages de l’assistant (⚙).';
  if (e instanceof Anthropic.PermissionDeniedError) return "Ta clé API n'a pas accès à ce modèle. Essaie un autre modèle dans les réglages.";
  if (e instanceof Anthropic.RateLimitError) return 'Trop de demandes en peu de temps. Réessaie dans un instant.';
  if (e instanceof Anthropic.BadRequestError) {
    const m = e.message || '';
    if (/credit|balance|billing/i.test(m)) return "Crédit API insuffisant : ajoute du crédit sur console.anthropic.com (c'est séparé de l'abonnement claude.ai).";
    return `Requête refusée par l'API : ${m}`;
  }
  if (e instanceof Anthropic.APIConnectionError) return 'Connexion impossible. Vérifie ta connexion internet.';
  if (e instanceof Anthropic.APIError) return `Erreur de l'API (${e.status ?? '?'}) : ${e.message}`;
  return (e as Error)?.message || String(e);
}

export async function send(text: string) {
  const state = useAI.getState();
  if (state.running || !text.trim()) return;
  const { apiKey, model, effort } = state.settings;
  if (!apiKey) {
    pushItem({ kind: 'error', text: "Ajoute d'abord ta clé API Anthropic dans les réglages de l'assistant (⚙)." });
    return;
  }

  const ed = useEditor.getState();
  const memory = useMemory.getState().notes;
  const prefix =
    state.history.length === 0 && memory.length ? `<preferences_utilisateur>\n- ${memory.join('\n- ')}\n</preferences_utilisateur>\n\n` : '';
  const context = `[Contexte : curseur à ${ed.time.toFixed(2)} s${ed.selection.length ? `, clips sélectionnés : ${ed.selection.join(', ')}` : ', aucun clip sélectionné'}]`;
  const startLength = state.history.length;
  const history: MessageParam[] = [...state.history, { role: 'user', content: `${prefix}${text}\n\n${context}` }];

  pushItem({ kind: 'user', text });
  useAI.setState({ running: true, history });
  controller = new AbortController();
  const client = new Anthropic({ apiKey, dangerouslyAllowBrowser: true, maxRetries: 2 });
  beginBatch();
  let parseRetries = 0;

  try {
    for (let step = 0; step < 40; step++) {
      let textIndex = -1;
      const stream = client.beta.messages.stream(
        {
          model,
          max_tokens: 32000,
          system: [{ type: 'text', text: SYSTEM_PROMPT, cache_control: { type: 'ephemeral' } }],
          tools: TOOLS,
          messages: history,
          thinking: { type: 'adaptive' },
          output_config: { effort },
          betas: ['server-side-fallback-2026-07-01'],
          fallbacks: 'default',
        },
        { signal: controller.signal },
      );
      stream.on('text', (delta) => {
        useAI.setState((s) => {
          const items = [...s.items];
          if (textIndex < 0) {
            textIndex = items.length;
            items.push({ kind: 'assistant', text: '' });
          }
          const it = items[textIndex] as { kind: 'assistant'; text: string };
          items[textIndex] = { ...it, text: it.text + delta };
          return { items };
        });
      });

      let msg: Anthropic.Beta.Messages.BetaMessage;
      try {
        msg = await stream.finalMessage();
        parseRetries = 0;
      } catch (err) {
        // Entrée d'outil illisible ou connexion coupée en plein flux : on refait le tour (2 fois max).
        if (err instanceof Anthropic.APIError || parseRetries++ >= 2) throw err;
        continue;
      }

      history.push({ role: 'assistant', content: msg.content });
      useAI.setState({ history: [...history] });

      if (msg.stop_reason === 'refusal') {
        pushItem({ kind: 'error', text: "L'IA a refusé de traiter cette demande." });
        break;
      }
      if (msg.stop_reason === 'pause_turn') continue;

      const uses = msg.content.filter((b): b is Anthropic.Beta.Messages.BetaToolUseBlock => b.type === 'tool_use');
      if (!uses.length) break;

      const results: ToolResult[] = [];
      for (const u of uses) {
        if (msg.stop_reason === 'max_tokens') {
          results.push({ type: 'tool_result', tool_use_id: u.id, is_error: true, content: 'Entrée tronquée (limite de longueur atteinte) : recommence en plus court.' });
          continue;
        }
        const r = await execTool(u.name, u.input);
        pushItem({ kind: 'tool', label: r.label, error: r.isError ? String(r.content) : undefined });
        results.push({ type: 'tool_result', tool_use_id: u.id, content: r.content, ...(r.isError ? { is_error: true } : {}) });
      }
      history.push({ role: 'user', content: results });
      useAI.setState({ history: [...history] });
    }
  } catch (e) {
    pushItem({ kind: 'error', text: describeError(e) });
    // On revient à l'historique d'avant cette demande pour garder une conversation valide.
    useAI.setState({ history: useAI.getState().history.slice(0, startLength) });
  } finally {
    controller = null;
    const changed = endBatch();
    useAI.setState({ running: false });
    if (changed) pushItem({ kind: 'undo', undone: false, pastLength: useEditor.getState().past.length });
  }
}

/** Annule d'un coup toutes les modifications faites par l'assistant lors de sa dernière réponse. */
export function undoAssistant(index: number) {
  const items = useAI.getState().items;
  const it = items[index];
  if (it?.kind !== 'undo' || it.undone) return;
  const ed = useEditor.getState();
  if (ed.past.length !== it.pastLength || ed.future.length) {
    toast("Tu as modifié le montage depuis : utilise plutôt Annuler (Ctrl/Cmd+Z) pour revenir en arrière étape par étape.", 'error');
    return;
  }
  undo();
  useAI.setState({ items: items.map((x, i) => (i === index ? { ...it, undone: true } : x)) });
}
