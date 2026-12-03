// Bibliothèque d'effets vidéo (shaders GLSL). Chaque effet est une passe appliquée à l'image du clip.
// Dans le code GLSL : src(uv) lit l'image (couleurs prémultipliées), uv a son origine en haut à gauche,
// u_time = secondes depuis le début du clip, u_res = taille en pixels, et chaque paramètre « k » est p_k.

export interface EffectParamDef {
  k: string;
  label: string;
  min: number;
  max: number;
  def: number;
  step?: number;
}

export interface EffectDef {
  id: string;
  name: string;
  cat: string;
  params: EffectParamDef[];
  glsl: string;
}

export const EFFECT_CATEGORIES = ['Flou', 'Distorsion', 'Glitch & rétro', 'Lumière', 'Artistique', 'Couleur', 'Particules', 'Mouvement', 'Cadre'];

const P = (k: string, label: string, min: number, max: number, def: number, step?: number): EffectParamDef => ({ k, label, min, max, def, step });

const AMOUNT = P('amount', 'Intensité', 0, 1, 0.6);
const SPEED = P('speed', 'Vitesse', 0, 4, 1);

export const EFFECTS: EffectDef[] = [
  // ---------- Flou ----------
  {
    id: 'motion-blur', name: 'Flou de mouvement', cat: 'Flou',
    params: [P('strength', 'Intensité', 0, 1, 0.4), P('angle', 'Angle', 0, 360, 0, 1)],
    glsl: `vec4 effect(vec2 uv){ vec2 d=vec2(cos(radians(p_angle)),sin(radians(p_angle)))*p_strength*0.08; vec4 a=vec4(0.); for(int i=0;i<32;i++){ a+=src(uv+d*(float(i)/31.0-0.5)); } return a/32.0; }`,
  },
  {
    id: 'zoom-blur', name: 'Flou radial (zoom)', cat: 'Flou',
    params: [P('strength', 'Intensité', 0, 1, 0.35), P('cx', 'Centre X', -0.5, 0.5, 0), P('cy', 'Centre Y', -0.5, 0.5, 0)],
    glsl: `vec4 effect(vec2 uv){ vec2 c=vec2(0.5)+vec2(p_cx,p_cy); vec4 a=vec4(0.); for(int i=0;i<32;i++){ float s=1.0-p_strength*0.3*float(i)/31.0; a+=src(c+(uv-c)*s); } return a/32.0; }`,
  },
  {
    id: 'spin-blur', name: 'Flou tournant', cat: 'Flou',
    params: [P('strength', 'Intensité', 0, 1, 0.35)],
    glsl: `vec4 effect(vec2 uv){ float ar=u_res.x/u_res.y; vec2 d=uv-0.5; d.x*=ar; vec4 a=vec4(0.); for(int i=0;i<32;i++){ float t=(float(i)/31.0-0.5)*p_strength*0.4; vec2 r=mat2(cos(t),sin(t),-sin(t),cos(t))*d; r.x/=ar; a+=src(0.5+r); } return a/32.0; }`,
  },
  {
    id: 'bokeh', name: 'Flou artistique', cat: 'Flou',
    params: [P('radius', 'Rayon', 0, 1, 0.4)],
    glsl: `vec4 effect(vec2 uv){ float ar=u_res.x/u_res.y; vec4 a=vec4(0.); for(int i=0;i<48;i++){ float fi=float(i); float r=sqrt((fi+0.5)/48.0)*p_radius*0.03; float th=fi*2.39996; a+=src(uv+vec2(cos(th)/ar,sin(th))*r); } return a/48.0; }`,
  },
  {
    id: 'tilt-shift', name: 'Miniature (tilt-shift)', cat: 'Flou',
    params: [P('pos', 'Position', -0.5, 0.5, 0), P('width', 'Zone nette', 0, 1, 0.25), P('blur', 'Flou', 0, 1, 0.7)],
    glsl: `vec4 effect(vec2 uv){ float ar=u_res.x/u_res.y; float d=abs(uv.y-0.5-p_pos); float b=smoothstep(p_width*0.5,p_width*0.5+0.25,d)*p_blur*0.02; vec4 a=vec4(0.); for(int i=0;i<32;i++){ float fi=float(i); float r=sqrt((fi+0.5)/32.0)*b; float th=fi*2.39996; a+=src(uv+vec2(cos(th)/ar,sin(th))*r); } a/=32.0; vec3 c=rgbOf(a); c=mix(vec3(luma(c)),c,1.25); return withRgb(c,a.a); }`,
  },
  {
    id: 'focus', name: 'Mise au point centrale', cat: 'Flou',
    params: [P('radius', 'Zone nette', 0, 1, 0.35), P('blur', 'Flou', 0, 1, 0.6)],
    glsl: `vec4 effect(vec2 uv){ float ar=u_res.x/u_res.y; vec2 q=uv-0.5; q.x*=ar; float b=smoothstep(p_radius*0.6,p_radius*0.6+0.35,length(q))*p_blur*0.025; vec4 a=vec4(0.); for(int i=0;i<32;i++){ float fi=float(i); float r=sqrt((fi+0.5)/32.0)*b; float th=fi*2.39996; a+=src(uv+vec2(cos(th)/ar,sin(th))*r); } return a/32.0; }`,
  },

  // ---------- Distorsion ----------
  {
    id: 'fisheye', name: 'Fisheye', cat: 'Distorsion',
    params: [P('strength', 'Intensité', -1, 1, 0.5)],
    glsl: `vec4 effect(vec2 uv){ float ar=u_res.x/u_res.y; vec2 p=uv*2.0-1.0; p.x*=ar; float r2=dot(p,p)/(ar*ar*0.5+0.5); vec2 q=p*(1.0+p_strength*0.35*r2)/(1.0+max(p_strength,0.0)*0.35); q.x/=ar; vec2 s=q*0.5+0.5; if(s.x<0.0||s.y<0.0||s.x>1.0||s.y>1.0) return vec4(0.); return src(s); }`,
  },
  {
    id: 'bulge', name: 'Renflement', cat: 'Distorsion',
    params: [P('strength', 'Intensité', 0, 1, 0.6), P('radius', 'Rayon', 0.05, 1, 0.4), P('cx', 'Centre X', -0.5, 0.5, 0), P('cy', 'Centre Y', -0.5, 0.5, 0)],
    glsl: `vec4 effect(vec2 uv){ float ar=u_res.x/u_res.y; vec2 c=vec2(0.5)+vec2(p_cx,p_cy); vec2 d=uv-c; d.x*=ar; float r=length(d)/p_radius; if(r<1.0){ d*=mix(1.0,smoothstep(0.0,1.0,r),p_strength); } d.x/=ar; return src(c+d); }`,
  },
  {
    id: 'pinch', name: 'Pincement', cat: 'Distorsion',
    params: [P('strength', 'Intensité', 0, 1, 0.5), P('radius', 'Rayon', 0.05, 1, 0.45)],
    glsl: `vec4 effect(vec2 uv){ float ar=u_res.x/u_res.y; vec2 d=uv-0.5; d.x*=ar; float r=length(d)/p_radius; if(r<1.0){ d/=mix(1.0,max(0.15,smoothstep(0.0,1.0,r)),p_strength); } d.x/=ar; return src(0.5+d); }`,
  },
  {
    id: 'swirl', name: 'Tourbillon', cat: 'Distorsion',
    params: [P('angle', 'Torsion', -10, 10, 3), P('radius', 'Rayon', 0.05, 1, 0.5), SPEED],
    glsl: `vec4 effect(vec2 uv){ float ar=u_res.x/u_res.y; vec2 d=uv-0.5; d.x*=ar; float r=length(d); float k=max(0.0,1.0-r/p_radius); float a=(p_angle+sin(u_time*p_speed)*p_speed)*k*k; d=mat2(cos(a),sin(a),-sin(a),cos(a))*d; d.x/=ar; return src(0.5+d); }`,
  },
  {
    id: 'ripple', name: 'Ondulation', cat: 'Distorsion',
    params: [P('amp', 'Amplitude', 0, 1, 0.3), P('freq', 'Fréquence', 1, 80, 30), SPEED],
    glsl: `vec4 effect(vec2 uv){ float ar=u_res.x/u_res.y; vec2 d=uv-0.5; d.x*=ar; float r=length(d); vec2 n=r>0.0001?d/r:vec2(0.); float w=sin(r*p_freq-u_time*p_speed*6.0)*p_amp*0.02; vec2 q=d+n*w; q.x/=ar; return src(0.5+q); }`,
  },
  {
    id: 'wave', name: 'Vague', cat: 'Distorsion',
    params: [P('amp', 'Amplitude', 0, 1, 0.3), P('freq', 'Fréquence', 1, 60, 12), SPEED],
    glsl: `vec4 effect(vec2 uv){ uv.x+=sin(uv.y*p_freq+u_time*p_speed*4.0)*p_amp*0.03; return src(uv); }`,
  },
  {
    id: 'heat', name: 'Brume de chaleur', cat: 'Distorsion',
    params: [AMOUNT, SPEED],
    glsl: `vec4 effect(vec2 uv){ float n=noise(uv*vec2(8.0,24.0)+vec2(0.0,u_time*p_speed*2.0)); uv.x+=(n-0.5)*p_amount*0.025; return src(uv); }`,
  },
  {
    id: 'glass', name: 'Verre dépoli', cat: 'Distorsion',
    params: [AMOUNT],
    glsl: `vec4 effect(vec2 uv){ vec2 j=vec2(hash(uv*u_res),hash(uv*u_res+17.0))-0.5; return src(uv+j*p_amount*0.03); }`,
  },
  {
    id: 'water-reflect', name: "Reflet dans l'eau", cat: 'Distorsion',
    params: [P('level', 'Niveau', 0.2, 0.9, 0.6), P('amp', 'Vagues', 0, 1, 0.4), SPEED],
    glsl: `vec4 effect(vec2 uv){ if(uv.y<p_level) return src(uv); float dy=uv.y-p_level; vec2 q=vec2(uv.x+sin(dy*80.0+u_time*p_speed*3.0)*0.006*p_amp, p_level-dy); vec4 c=src(q); return vec4(c.rgb*0.75,c.a); }`,
  },
  {
    id: 'mirror', name: 'Miroir', cat: 'Distorsion',
    params: [P('mode', 'Mode (0 gauche-droite, 1 haut-bas, 2 quatre)', 0, 2, 0, 1)],
    glsl: `vec4 effect(vec2 uv){ if(p_mode<0.5||p_mode>1.5){ uv.x=uv.x>0.5?1.0-uv.x:uv.x; } if(p_mode>0.5){ uv.y=uv.y>0.5?1.0-uv.y:uv.y; } return src(uv); }`,
  },
  {
    id: 'kaleido', name: 'Kaléidoscope', cat: 'Distorsion',
    params: [P('segments', 'Segments', 2, 16, 6, 1), P('rot', 'Rotation', -2, 2, 0.3)],
    glsl: `vec4 effect(vec2 uv){ float ar=u_res.x/u_res.y; vec2 d=uv-0.5; d.x*=ar; float r=length(d); float a=atan(d.y,d.x)+u_time*p_rot; float s=6.2831853/max(2.0,p_segments); a=mod(a,s); a=abs(a-s*0.5); vec2 q=vec2(cos(a),sin(a))*r; q.x/=ar; return src(0.5+q); }`,
  },
  {
    id: 'pixelate', name: 'Pixellisation', cat: 'Distorsion',
    params: [P('size', 'Taille des pixels', 2, 120, 24, 1)],
    glsl: `vec4 effect(vec2 uv){ vec2 s=vec2(p_size)/u_res; return src((floor(uv/s)+0.5)*s); }`,
  },
  {
    id: 'hexagons', name: 'Mosaïque hexagonale', cat: 'Distorsion',
    params: [P('size', 'Taille', 4, 120, 28, 1)],
    glsl: `vec4 effect(vec2 uv){ vec2 p=uv*u_res/p_size; vec2 r=vec2(1.0,1.7320508); vec2 h=r*0.5; vec2 a=mod(p,r)-h; vec2 b=mod(p-h,r)-h; vec2 g=dot(a,a)<dot(b,b)?a:b; vec2 c=p-g; return src(c*p_size/u_res); }`,
  },
  {
    id: 'split-screen', name: 'Multi-écran', cat: 'Distorsion',
    params: [P('count', 'Nombre (par côté)', 2, 4, 2, 1)],
    glsl: `vec4 effect(vec2 uv){ return src(fract(uv*floor(p_count))); }`,
  },

  // ---------- Glitch & rétro ----------
  {
    id: 'glitch', name: 'Glitch numérique', cat: 'Glitch & rétro',
    params: [AMOUNT, SPEED],
    glsl: `vec4 effect(vec2 uv){ float tt=floor(u_time*p_speed*12.0); float band=floor(uv.y*24.0); float r=hash(vec2(band,tt)); vec2 q=uv; float on=step(1.0-p_amount*0.45,r); q.x+=on*(hash(vec2(band,tt+3.0))-0.5)*p_amount*0.25; float sh=on*p_amount*0.02; vec4 c=src(q); float cr=src(q+vec2(sh,0.0)).r; float cb=src(q-vec2(sh,0.0)).b; return vec4(cr,c.g,cb,c.a); }`,
  },
  {
    id: 'rgb-split', name: 'Décalage RGB', cat: 'Glitch & rétro',
    params: [AMOUNT, P('angle', 'Angle', 0, 360, 0, 1), P('pulse', 'Pulsation', 0, 1, 0)],
    glsl: `vec4 effect(vec2 uv){ float k=p_amount*0.015*(1.0+p_pulse*sin(u_time*8.0)); vec2 o=vec2(cos(radians(p_angle)),sin(radians(p_angle)))*k; vec4 c=src(uv); vec4 r=src(uv+o); vec4 b=src(uv-o); return vec4(r.r,c.g,b.b,max(c.a,max(r.a,b.a))); }`,
  },
  {
    id: 'vhs', name: 'VHS', cat: 'Glitch & rétro',
    params: [AMOUNT],
    glsl: `vec4 effect(vec2 uv){ float t=u_time; float j=(noise(vec2(uv.y*80.0,t*20.0))-0.5)*0.004*p_amount; float band=smoothstep(0.0,0.02,abs(fract(uv.y*0.5-t*0.15)-0.5)-0.47); j+=(1.0-band)*0.01*p_amount; vec2 q=uv+vec2(j,0.0); vec3 c; c.r=rgbOf(src(q+vec2(0.004*p_amount,0.0))).r; c.g=rgbOf(src(q)).g; c.b=rgbOf(src(q-vec2(0.004*p_amount,0.0))).b; c=mix(c,vec3(luma(c)),0.15*p_amount); c*=0.9+0.1*sin(uv.y*u_res.y*1.5); c+=(hash(uv*u_res+t)-0.5)*0.12*p_amount; c=mix(c,c*vec3(1.05,0.98,1.1),p_amount); return withRgb(c,src(q).a); }`,
  },
  {
    id: 'crt', name: 'Écran cathodique', cat: 'Glitch & rétro',
    params: [AMOUNT, P('curve', 'Courbure', 0, 1, 0.4)],
    glsl: `vec4 effect(vec2 uv){ vec2 p=uv*2.0-1.0; p*=1.0+p_curve*0.12*dot(p.yx,p.yx); vec2 q=p*0.5+0.5; if(q.x<0.0||q.y<0.0||q.x>1.0||q.y>1.0) return vec4(0.0,0.0,0.0,1.0); vec4 s=src(q); vec3 c=rgbOf(s); float l=0.75+0.25*sin(q.y*u_res.y*3.14159); c*=mix(1.0,l,p_amount); float m=mod(floor(q.x*u_res.x),3.0); vec3 mask=m<1.0?vec3(1.1,0.9,0.9):(m<2.0?vec3(0.9,1.1,0.9):vec3(0.9,0.9,1.1)); c*=mix(vec3(1.0),mask,p_amount); c*=1.0-0.35*p_amount*dot(p,p)*0.5; return withRgb(c*1.1,s.a); }`,
  },
  {
    id: 'old-film', name: 'Vieux film', cat: 'Glitch & rétro',
    params: [AMOUNT],
    glsl: `vec4 effect(vec2 uv){ float t=floor(u_time*18.0); vec2 q=uv+vec2(0.0,(hash(vec2(t,1.0))-0.5)*0.004*p_amount); vec4 s=src(q); vec3 c=rgbOf(s); float l=luma(c); vec3 sep=vec3(l)*vec3(1.07,0.95,0.78); c=mix(c,sep,p_amount); c*=1.0-0.12*p_amount*hash(vec2(t,2.0)); float x=hash(vec2(t,5.0)); float scratch=smoothstep(0.0015,0.0,abs(uv.x-x))*step(0.6,hash(vec2(t,9.0))); c=mix(c,vec3(0.9),scratch*p_amount); float dust=step(0.9985,hash(floor(uv*u_res/3.0)+t)); c=mix(c,vec3(0.05),dust*p_amount); float v=distance(uv,vec2(0.5)); c*=1.0-smoothstep(0.35,0.85,v)*0.6*p_amount; c+=(hash(uv*u_res+t)-0.5)*0.08*p_amount; return withRgb(c,s.a); }`,
  },
  {
    id: 'super8', name: 'Super 8', cat: 'Glitch & rétro',
    params: [AMOUNT],
    glsl: `vec4 effect(vec2 uv){ float t=floor(u_time*16.0); vec2 q=uv+vec2((hash(vec2(t,3.0))-0.5)*0.003,(hash(vec2(t,4.0))-0.5)*0.006)*p_amount; vec4 s=src(q); vec3 c=rgbOf(s); c=mix(c,c*vec3(1.12,1.0,0.8)+vec3(0.05,0.02,0.0),p_amount); c=(c-0.5)*(1.0+0.15*p_amount)+0.5; c*=1.0+(hash(vec2(t,7.0))-0.5)*0.15*p_amount; vec2 d=abs(uv-0.5)*2.0; float frame=smoothstep(0.86,1.0,max(pow(d.x,4.0)+pow(d.y,4.0),0.0)); c*=1.0-frame*p_amount; c+=(hash(uv*u_res*0.5+t)-0.5)*0.15*p_amount; return withRgb(c,s.a); }`,
  },
  {
    id: 'tv-noise', name: 'Neige TV', cat: 'Glitch & rétro',
    params: [AMOUNT],
    glsl: `vec4 effect(vec2 uv){ vec4 s=src(uv); vec3 c=rgbOf(s); float n=hash(floor(uv*u_res/2.0)+fract(u_time*7.3)*100.0); c=mix(c,vec3(n),p_amount*0.6); c*=0.92+0.08*sin(uv.y*u_res.y*2.0); return withRgb(c,max(s.a,p_amount)); }`,
  },
  {
    id: 'datamosh', name: 'Pixels déchirés', cat: 'Glitch & rétro',
    params: [AMOUNT, SPEED],
    glsl: `vec4 effect(vec2 uv){ float t=floor(u_time*p_speed*8.0); vec2 cell=floor(uv*vec2(16.0,9.0)); float r=hash(cell+t); vec2 q=uv; if(r>1.0-p_amount*0.5){ q+=(vec2(hash(cell+t+1.0),hash(cell+t+2.0))-0.5)*0.08*p_amount; } float stretch=step(0.97-p_amount*0.1,hash(vec2(floor(uv.y*60.0),t))); q.x=mix(q.x,floor(q.x*8.0)/8.0,stretch); return src(q); }`,
  },
  {
    id: 'lcd', name: 'Grille LCD', cat: 'Glitch & rétro',
    params: [P('size', 'Taille', 3, 30, 8, 1), AMOUNT],
    glsl: `vec4 effect(vec2 uv){ vec2 px=uv*u_res/p_size; vec2 cuv=(floor(px)+0.5)*p_size/u_res; vec4 s=src(cuv); vec3 c=rgbOf(s); vec2 f=fract(px); float sub=floor(f.x*3.0); vec3 m=sub<1.0?vec3(c.r,0.,0.):(sub<2.0?vec3(0.,c.g,0.):vec3(0.,0.,c.b)); m*=3.0*smoothstep(0.5,0.35,abs(f.y-0.5)); return withRgb(mix(rgbOf(src(uv)),m,p_amount),s.a); }`,
  },

  // ---------- Lumière ----------
  {
    id: 'glow', name: 'Lueur (bloom)', cat: 'Lumière',
    params: [P('threshold', 'Seuil', 0, 1, 0.6), P('intensity', 'Intensité', 0, 3, 1), P('radius', 'Rayon', 0, 1, 0.5)],
    glsl: `vec4 effect(vec2 uv){ float ar=u_res.x/u_res.y; vec4 base=src(uv); vec3 acc=vec3(0.); for(int i=0;i<40;i++){ float fi=float(i); float r=sqrt((fi+0.5)/40.0)*p_radius*0.06; float th=fi*2.39996; vec3 c=rgbOf(src(uv+vec2(cos(th)/ar,sin(th))*r)); acc+=max(c-p_threshold,0.0)/(1.0-p_threshold+0.001); } acc/=40.0; vec3 c=rgbOf(base)+acc*p_intensity; return withRgb(c,max(base.a,min(1.0,luma(acc)*p_intensity))); }`,
  },
  {
    id: 'neon-edges', name: 'Contours néon', cat: 'Lumière',
    params: [P('intensity', 'Intensité', 0, 3, 1.5), P('hue', 'Teinte', 0, 360, 300, 1), P('cycle', 'Arc-en-ciel animé', 0, 1, 0), P('keep', "Image d'origine", 0, 1, 0.2)],
    glsl: `vec4 effect(vec2 uv){ vec2 e=1.0/u_res; float gx=luma(rgbOf(src(uv+vec2(e.x,0.))))-luma(rgbOf(src(uv-vec2(e.x,0.)))); float gy=luma(rgbOf(src(uv+vec2(0.,e.y))))-luma(rgbOf(src(uv-vec2(0.,e.y)))); float g=clamp(length(vec2(gx,gy))*4.0,0.0,1.0); float h=p_hue/360.0+p_cycle*(u_time*0.2+uv.x*0.5); vec3 col=hsv2rgb(vec3(h,0.85,1.0)); vec4 s=src(uv); vec3 c=rgbOf(s)*p_keep+col*g*p_intensity; return withRgb(c,s.a); }`,
  },
  {
    id: 'light-leak', name: 'Fuite de lumière', cat: 'Lumière',
    params: [P('intensity', 'Intensité', 0, 1, 0.6), SPEED, P('hue', 'Teinte', 0, 360, 25, 1)],
    glsl: `vec4 effect(vec2 uv){ vec4 s=src(uv); vec3 c=rgbOf(s); float t=u_time*p_speed*0.3; vec2 c1=vec2(0.1+0.3*sin(t),0.2+0.2*cos(t*1.3)); vec2 c2=vec2(0.9+0.2*cos(t*0.7),0.8+0.2*sin(t*0.9)); float l=exp(-distance(uv,c1)*3.0)+0.8*exp(-distance(uv,c2)*3.5); vec3 col=hsv2rgb(vec3(p_hue/360.0+0.05*sin(t),0.75,1.0)); vec3 add=col*l*p_intensity; c=1.0-(1.0-c)*(1.0-clamp(add,0.0,1.0)); return withRgb(c,s.a); }`,
  },
  {
    id: 'god-rays', name: 'Rayons lumineux', cat: 'Lumière',
    params: [P('intensity', 'Intensité', 0, 2, 0.8), P('cx', 'Source X', -0.5, 0.5, 0), P('cy', 'Source Y', -0.5, 0.5, -0.3)],
    glsl: `vec4 effect(vec2 uv){ vec2 c=vec2(0.5)+vec2(p_cx,p_cy); vec2 d=(uv-c)/40.0; vec2 q=uv; float decay=1.0; vec3 acc=vec3(0.); for(int i=0;i<40;i++){ q-=d; vec3 s=rgbOf(src(q)); acc+=max(s-0.55,0.0)*decay; decay*=0.96; } vec4 b=src(uv); vec3 col=rgbOf(b)+acc*p_intensity*0.15; return withRgb(col,b.a); }`,
  },
  {
    id: 'lens-flare', name: "Reflet d'objectif", cat: 'Lumière',
    params: [P('intensity', 'Intensité', 0, 2, 1), P('cx', 'Position X', -0.5, 0.5, 0.25), P('cy', 'Position Y', -0.5, 0.5, -0.25)],
    glsl: `vec4 effect(vec2 uv){ float ar=u_res.x/u_res.y; vec2 l=vec2(0.5)+vec2(p_cx,p_cy); vec2 d=uv-l; d.x*=ar; float core=0.02/(length(d)+0.02); vec3 col=vec3(1.0,0.9,0.7)*core*0.6; float streak=0.004/(abs(d.y)+0.004)*smoothstep(0.6,0.0,abs(d.x)); col+=vec3(0.6,0.75,1.0)*streak*0.4; vec2 axis=vec2(0.5)-l; for(int i=1;i<5;i++){ float fi=float(i); vec2 g=l+axis*fi*0.5; vec2 gd=uv-g; gd.x*=ar; float rr=0.02+0.015*fi; col+=hsv2rgb(vec3(fi*0.17,0.6,1.0))*smoothstep(rr,rr*0.6,length(gd))*0.25; } vec4 b=src(uv); vec3 c=1.0-(1.0-rgbOf(b))*(1.0-clamp(col*p_intensity,0.0,1.0)); return withRgb(c,b.a); }`,
  },
  {
    id: 'flash', name: 'Flash', cat: 'Lumière',
    params: [P('duration', 'Durée (s)', 0.05, 2, 0.3), P('intensity', 'Intensité', 0, 1, 1)],
    glsl: `vec4 effect(vec2 uv){ vec4 s=src(uv); float f=(1.0-smoothstep(0.0,p_duration,u_time))*p_intensity; return withRgb(mix(rgbOf(s),vec3(1.0),f),max(s.a,f)); }`,
  },
  {
    id: 'strobe', name: 'Stroboscope', cat: 'Lumière',
    params: [P('speed', 'Fréquence', 0.5, 15, 4), AMOUNT],
    glsl: `vec4 effect(vec2 uv){ vec4 s=src(uv); float f=step(0.5,fract(u_time*p_speed))*p_amount; return withRgb(mix(rgbOf(s),vec3(1.0),f*0.8),s.a); }`,
  },
  {
    id: 'shine', name: 'Brillance', cat: 'Lumière',
    params: [P('intensity', 'Intensité', 0, 1, 0.6), SPEED, P('width', 'Largeur', 0.01, 0.5, 0.12)],
    glsl: `vec4 effect(vec2 uv){ vec4 s=src(uv); float x=fract(u_time*p_speed*0.4)*2.0-0.5; float band=smoothstep(p_width,0.0,abs(uv.x+uv.y*0.4-x)); vec3 c=rgbOf(s)+band*p_intensity; return withRgb(c,s.a); }`,
  },
  {
    id: 'color-vignette', name: 'Vignette colorée', cat: 'Lumière',
    params: [AMOUNT, P('hue', 'Teinte', 0, 360, 330, 1)],
    glsl: `vec4 effect(vec2 uv){ vec4 s=src(uv); float v=smoothstep(0.25,0.85,distance(uv,vec2(0.5))*1.2); vec3 c=mix(rgbOf(s),hsv2rgb(vec3(p_hue/360.0,0.8,0.6)),v*p_amount); return withRgb(c,s.a); }`,
  },

  // ---------- Artistique ----------
  {
    id: 'sketch', name: 'Croquis', cat: 'Artistique',
    params: [AMOUNT],
    glsl: `vec4 effect(vec2 uv){ vec2 e=1.5/u_res; float tl=luma(rgbOf(src(uv+vec2(-e.x,-e.y)))); float t=luma(rgbOf(src(uv+vec2(0.,-e.y)))); float tr=luma(rgbOf(src(uv+vec2(e.x,-e.y)))); float l=luma(rgbOf(src(uv+vec2(-e.x,0.)))); float r=luma(rgbOf(src(uv+vec2(e.x,0.)))); float bl=luma(rgbOf(src(uv+vec2(-e.x,e.y)))); float b=luma(rgbOf(src(uv+vec2(0.,e.y)))); float br=luma(rgbOf(src(uv+vec2(e.x,e.y)))); float gx=tr+2.0*r+br-tl-2.0*l-bl; float gy=bl+2.0*b+br-tl-2.0*t-tr; float g=length(vec2(gx,gy)); float ink=1.0-clamp(g*2.0,0.0,1.0); ink*=0.92+0.08*hash(floor(uv*u_res/2.0)); vec4 s=src(uv); return withRgb(mix(rgbOf(s),vec3(ink),p_amount),s.a); }`,
  },
  {
    id: 'comic', name: 'Bande dessinée', cat: 'Artistique',
    params: [P('levels', 'Niveaux', 2, 8, 4, 1), P('lines', 'Contours', 0, 1, 0.8)],
    glsl: `vec4 effect(vec2 uv){ vec2 e=1.2/u_res; vec4 s=src(uv); vec3 c=rgbOf(s); c=floor(c*p_levels+0.5)/p_levels; float gx=luma(rgbOf(src(uv+vec2(e.x,0.))))-luma(rgbOf(src(uv-vec2(e.x,0.)))); float gy=luma(rgbOf(src(uv+vec2(0.,e.y))))-luma(rgbOf(src(uv-vec2(0.,e.y)))); float edge=smoothstep(0.08,0.2,length(vec2(gx,gy))); c*=1.0-edge*p_lines; c=mix(vec3(luma(c)),c,1.3); return withRgb(c,s.a); }`,
  },
  {
    id: 'posterize', name: 'Postérisation', cat: 'Artistique',
    params: [P('levels', 'Niveaux', 2, 16, 5, 1)],
    glsl: `vec4 effect(vec2 uv){ vec4 s=src(uv); vec3 c=floor(rgbOf(s)*p_levels+0.5)/p_levels; return withRgb(c,s.a); }`,
  },
  {
    id: 'halftone', name: 'Demi-teinte', cat: 'Artistique',
    params: [P('size', 'Taille', 3, 40, 10, 1), P('angle', 'Angle', 0, 90, 45, 1), P('color', 'Couleur', 0, 1, 0)],
    glsl: `vec4 effect(vec2 uv){ float a=radians(p_angle); mat2 R=mat2(cos(a),sin(a),-sin(a),cos(a)); vec2 p=R*(uv*u_res)/p_size; vec2 cell=floor(p)+0.5; vec2 cuv=(transpose(R)*(cell*p_size))/u_res; vec4 s=src(cuv); vec3 c=rgbOf(s); float l=luma(c); float r=sqrt(1.0-l)*0.62; float d=length(fract(p)-0.5); float dot_=smoothstep(r+0.06,r-0.06,d); vec3 ink=mix(vec3(0.05),c*0.6,p_color); vec3 outc=mix(vec3(0.97,0.95,0.9),ink,dot_); return withRgb(outc,src(uv).a); }`,
  },
  {
    id: 'duotone', name: 'Bichromie', cat: 'Artistique',
    params: [P('h1', 'Teinte des ombres', 0, 360, 250, 1), P('h2', 'Teinte des lumières', 0, 360, 45, 1), P('amount', 'Intensité', 0, 1, 1)],
    glsl: `vec4 effect(vec2 uv){ vec4 s=src(uv); vec3 c=rgbOf(s); float l=smoothstep(0.05,0.95,luma(c)); vec3 d=mix(hsv2rgb(vec3(p_h1/360.0,0.85,0.35)),hsv2rgb(vec3(p_h2/360.0,0.7,1.0)),l); return withRgb(mix(c,d,p_amount),s.a); }`,
  },
  {
    id: 'pop-art', name: 'Pop art', cat: 'Artistique',
    params: [P('levels', 'Niveaux', 2, 6, 3, 1)],
    glsl: `vec4 effect(vec2 uv){ vec2 q=fract(uv*2.0); vec2 id=floor(uv*2.0); vec4 s=src(q); float l=floor(luma(rgbOf(s))*p_levels)/p_levels; float h=hash(id+3.0); vec3 a=hsv2rgb(vec3(h,0.9,0.3)); vec3 b=hsv2rgb(vec3(fract(h+0.5),0.9,1.0)); return withRgb(mix(a,b,l),s.a); }`,
  },
  {
    id: 'invert', name: 'Négatif', cat: 'Artistique',
    params: [P('amount', 'Intensité', 0, 1, 1)],
    glsl: `vec4 effect(vec2 uv){ vec4 s=src(uv); vec3 c=rgbOf(s); return withRgb(mix(c,1.0-c,p_amount),s.a); }`,
  },
  {
    id: 'thermal', name: 'Caméra thermique', cat: 'Artistique',
    params: [AMOUNT],
    glsl: `vec4 effect(vec2 uv){ vec4 s=src(uv); float l=luma(rgbOf(s)); vec3 t=l<0.25?mix(vec3(0.,0.,0.3),vec3(0.4,0.,0.7),l*4.0):(l<0.5?mix(vec3(0.4,0.,0.7),vec3(1.,0.1,0.1),(l-0.25)*4.0):(l<0.75?mix(vec3(1.,0.1,0.1),vec3(1.,0.85,0.),(l-0.5)*4.0):mix(vec3(1.,0.85,0.),vec3(1.),(l-0.75)*4.0))); return withRgb(mix(rgbOf(s),t,p_amount),s.a); }`,
  },
  {
    id: 'night-vision', name: 'Vision nocturne', cat: 'Artistique',
    params: [AMOUNT],
    glsl: `vec4 effect(vec2 uv){ vec4 s=src(uv); float l=luma(rgbOf(s))*1.6; l+=(hash(uv*u_res+u_time)-0.5)*0.25; vec3 g=vec3(0.15,1.0,0.25)*l; g*=0.85+0.15*sin(uv.y*u_res.y*1.2); g*=1.0-smoothstep(0.3,0.75,distance(uv,vec2(0.5))); return withRgb(mix(rgbOf(s),g,p_amount),s.a); }`,
  },
  {
    id: 'xray', name: 'Rayons X', cat: 'Artistique',
    params: [AMOUNT],
    glsl: `vec4 effect(vec2 uv){ vec4 s=src(uv); float l=1.0-luma(rgbOf(s)); vec3 x=vec3(0.75,0.9,1.0)*pow(l,1.4); return withRgb(mix(rgbOf(s),x,p_amount),s.a); }`,
  },
  {
    id: 'emboss', name: 'Relief', cat: 'Artistique',
    params: [AMOUNT],
    glsl: `vec4 effect(vec2 uv){ vec2 e=1.5/u_res; vec4 s=src(uv); float d=luma(rgbOf(src(uv-e)))-luma(rgbOf(src(uv+e))); vec3 em=vec3(0.5+d*2.0); return withRgb(mix(rgbOf(s),em,p_amount),s.a); }`,
  },
  {
    id: 'oil', name: "Peinture à l'huile", cat: 'Artistique',
    params: [P('radius', 'Pinceau', 1, 6, 3, 1)],
    glsl: `vec4 effect(vec2 uv){ vec2 e=p_radius/u_res; vec3 m[4]; vec3 v[4]; for(int k=0;k<4;k++){ m[k]=vec3(0.); v[k]=vec3(0.); } for(int j=0;j<4;j++){ for(int i=0;i<4;i++){ vec2 o=vec2(float(i),float(j))*e*0.5; vec3 a=rgbOf(src(uv+vec2(-o.x,-o.y))); vec3 b=rgbOf(src(uv+vec2(o.x,-o.y))); vec3 c=rgbOf(src(uv+vec2(-o.x,o.y))); vec3 d=rgbOf(src(uv+vec2(o.x,o.y))); m[0]+=a; v[0]+=a*a; m[1]+=b; v[1]+=b*b; m[2]+=c; v[2]+=c*c; m[3]+=d; v[3]+=d*d; } } float best=1e9; vec3 res=vec3(0.); for(int k=0;k<4;k++){ vec3 mm=m[k]/16.0; vec3 vv=abs(v[k]/16.0-mm*mm); float s=vv.r+vv.g+vv.b; if(s<best){ best=s; res=mm; } } return withRgb(res,src(uv).a); }`,
  },
  {
    id: 'watercolor', name: 'Aquarelle', cat: 'Artistique',
    params: [AMOUNT],
    glsl: `vec4 effect(vec2 uv){ vec2 w=vec2(noise(uv*12.0),noise(uv*12.0+7.0))-0.5; vec4 s=src(uv+w*0.012*p_amount); vec3 c=rgbOf(s); c=floor(c*6.0+0.5)/6.0; c=mix(c,vec3(1.0),0.12*p_amount); float paper=0.94+0.06*noise(uv*u_res*0.08); c*=mix(1.0,paper,p_amount); float edge=smoothstep(0.0,0.03,abs(noise(uv*30.0)-0.5)); c*=mix(1.0,0.9+0.1*edge,p_amount); return withRgb(c,s.a); }`,
  },
  {
    id: 'dots', name: 'Points LED', cat: 'Artistique',
    params: [P('size', 'Taille', 4, 40, 12, 1)],
    glsl: `vec4 effect(vec2 uv){ vec2 p=uv*u_res/p_size; vec2 cuv=(floor(p)+0.5)*p_size/u_res; vec4 s=src(cuv); float d=length(fract(p)-0.5); vec3 c=rgbOf(s)*smoothstep(0.45,0.3,d)*1.3; return vec4(c*s.a,s.a); }`,
  },
  {
    id: 'ascii', name: 'Matrice', cat: 'Artistique',
    params: [P('size', 'Taille', 6, 30, 12, 1)],
    glsl: `vec4 effect(vec2 uv){ vec2 p=uv*u_res/p_size; vec2 cell=floor(p); vec2 cuv=(cell+0.5)*p_size/u_res; float l=luma(rgbOf(src(cuv))); vec2 f=fract(p); float glyph=step(0.5,hash(cell+floor(u_time*6.0+hash(cell)*10.0)))*step(0.15,f.x)*step(f.x,0.85)*step(0.1,f.y)*step(f.y,0.9); float bar=step(0.35,fract(f.y*4.0)); vec3 c=vec3(0.2,1.0,0.4)*l*1.6*glyph*bar; return vec4(c,1.0); }`,
  },

  // ---------- Couleur ----------
  {
    id: 'selective', name: 'Couleur sélective', cat: 'Couleur',
    params: [P('hue', 'Teinte gardée', 0, 360, 0, 1), P('range', 'Tolérance', 0.02, 0.5, 0.08)],
    glsl: `vec4 effect(vec2 uv){ vec4 s=src(uv); vec3 c=rgbOf(s); vec3 h=rgb2hsv(c); float d=abs(fract(h.x-p_hue/360.0+0.5)-0.5); float keep=smoothstep(p_range,p_range*0.5,d)*smoothstep(0.1,0.25,h.y); return withRgb(mix(vec3(luma(c)),c,keep),s.a); }`,
  },
  {
    id: 'rainbow', name: 'Arc-en-ciel', cat: 'Couleur',
    params: [AMOUNT, SPEED],
    glsl: `vec4 effect(vec2 uv){ vec4 s=src(uv); vec3 h=rgb2hsv(rgbOf(s)); h.x=fract(h.x+u_time*p_speed*0.25+uv.x*0.3*p_amount); h.y=max(h.y,0.5*p_amount); return withRgb(mix(rgbOf(s),hsv2rgb(h),p_amount),s.a); }`,
  },
  {
    id: 'color-cycle', name: 'Cycle de teintes', cat: 'Couleur',
    params: [SPEED],
    glsl: `vec4 effect(vec2 uv){ vec4 s=src(uv); vec3 h=rgb2hsv(rgbOf(s)); h.x=fract(h.x+u_time*p_speed*0.2); return withRgb(hsv2rgb(h),s.a); }`,
  },
  {
    id: 'gradient-map', name: 'Dégradé coloré', cat: 'Couleur',
    params: [P('h1', 'Teinte 1', 0, 360, 280, 1), P('h2', 'Teinte 2', 0, 360, 190, 1), P('amount', 'Intensité', 0, 1, 0.6)],
    glsl: `vec4 effect(vec2 uv){ vec4 s=src(uv); vec3 g=mix(hsv2rgb(vec3(p_h1/360.0,0.8,1.0)),hsv2rgb(vec3(p_h2/360.0,0.8,1.0)),uv.x*0.6+uv.y*0.4); vec3 c=rgbOf(s); vec3 o=c*(1.0-p_amount)+(c*g*1.4)*p_amount; return withRgb(o,s.a); }`,
  },
  {
    id: 'bleach', name: 'Sans blanchiment', cat: 'Couleur',
    params: [AMOUNT],
    glsl: `vec4 effect(vec2 uv){ vec4 s=src(uv); vec3 c=rgbOf(s); float l=luma(c); vec3 bl=vec3(l); vec3 r=l<0.5?2.0*c*bl:1.0-2.0*(1.0-c)*(1.0-bl); return withRgb(mix(c,r,p_amount),s.a); }`,
  },
  {
    id: 'cross-process', name: 'Traitement croisé', cat: 'Couleur',
    params: [AMOUNT],
    glsl: `vec4 effect(vec2 uv){ vec4 s=src(uv); vec3 c=rgbOf(s); vec3 x=vec3(smoothstep(0.05,0.95,c.r),pow(c.g,0.9)*1.05,c.b*0.7+0.15); return withRgb(mix(c,x,p_amount),s.a); }`,
  },

  // ---------- Particules ----------
  {
    id: 'snow', name: 'Neige', cat: 'Particules',
    params: [P('density', 'Densité', 0, 1, 0.5), SPEED, P('size', 'Taille', 0.2, 3, 1)],
    glsl: `vec4 effect(vec2 uv){ vec4 b=src(uv); float acc=0.0; for(int l=0;l<3;l++){ float fl=float(l); float sc=10.0+fl*8.0; vec2 p=uv*vec2(u_res.x/u_res.y,1.0)*sc; p.y-=u_time*p_speed*(1.5-fl*0.3); p.x+=sin(u_time*0.7+fl)*0.5; vec2 cell=floor(p); vec2 f=fract(p); float h=hash(cell+fl*13.0); vec2 pos=vec2(hash(cell+fl*7.0+1.3),hash(cell+fl*3.0+5.1))*0.8+0.1; pos.x+=sin(u_time*2.0+h*6.28)*0.08; float r=0.05*p_size*(0.6+h*0.6); acc+=smoothstep(r,r*0.3,length(f-pos))*step(1.0-p_density,h)*(1.0-fl*0.25); } acc=clamp(acc,0.0,1.0); return vec4(b.rgb*(1.0-acc)+vec3(acc),max(b.a,acc)); }`,
  },
  {
    id: 'rain', name: 'Pluie', cat: 'Particules',
    params: [P('density', 'Densité', 0, 1, 0.6), SPEED, P('angle', 'Inclinaison', -0.5, 0.5, 0.15)],
    glsl: `vec4 effect(vec2 uv){ vec4 b=src(uv); float acc=0.0; for(int l=0;l<3;l++){ float fl=float(l); vec2 p=uv; p.x+=p.y*p_angle; p*=vec2(60.0+fl*30.0,6.0+fl*2.0); p.y-=u_time*p_speed*(8.0+fl*3.0); vec2 cell=floor(p); vec2 f=fract(p); float h=hash(cell+fl*17.0); float drop=smoothstep(0.08,0.0,abs(f.x-0.5))*smoothstep(0.0,0.4,f.y)*smoothstep(1.0,0.6,f.y); acc+=drop*step(1.0-p_density*0.6,h)*0.5; } vec3 c=rgbOf(b)*0.92+vec3(0.75,0.82,0.9)*acc; return vec4(c*max(b.a,acc),max(b.a,acc)); }`,
  },
  {
    id: 'sparkles', name: 'Paillettes', cat: 'Particules',
    params: [P('density', 'Densité', 0, 1, 0.5), P('size', 'Taille', 0.2, 3, 1), P('hue', 'Teinte', 0, 360, 45, 1)],
    glsl: `vec4 effect(vec2 uv){ vec4 b=src(uv); vec3 acc=vec3(0.); for(int l=0;l<2;l++){ float fl=float(l); vec2 p=uv*vec2(u_res.x/u_res.y,1.0)*(8.0+fl*6.0); vec2 cell=floor(p); vec2 f=fract(p)-0.5; float h=hash(cell+fl*9.0); vec2 o=vec2(hash(cell+2.0),hash(cell+4.0))-0.5; vec2 d=f-o*0.6; float tw=pow(max(0.0,sin(u_time*3.0+h*40.0)),6.0); float r=0.04*p_size; float star=(r/(abs(d.x)+0.002)*r/(abs(d.y)+0.002))*0.15+smoothstep(r,0.0,length(d)); acc+=hsv2rgb(vec3(p_hue/360.0+h*0.1,0.4,1.0))*star*tw*step(1.0-p_density,h); } acc=clamp(acc,0.0,1.0); vec3 c=1.0-(1.0-rgbOf(b))*(1.0-acc); float a=max(b.a,luma(acc)); return vec4(c*a,a); }`,
  },
  {
    id: 'hearts', name: 'Cœurs flottants', cat: 'Particules',
    params: [P('density', 'Densité', 0, 1, 0.4), SPEED, P('size', 'Taille', 0.3, 3, 1)],
    glsl: `float heartSdf(vec2 p){ p.y=-p.y+0.25; p.x=abs(p.x); if(p.y+p.x>1.0) return sqrt(dot(p-vec2(0.25,0.75),p-vec2(0.25,0.75)))-sqrt(2.0)/4.0; return sqrt(min(dot(p-vec2(0.0,1.0),p-vec2(0.0,1.0)),dot(p-0.5*max(p.x+p.y,0.0),p-0.5*max(p.x+p.y,0.0))))*sign(p.x-p.y); }
vec4 effect(vec2 uv){ vec4 b=src(uv); vec3 acc=vec3(0.); float al=0.0; vec2 p=uv*vec2(u_res.x/u_res.y,1.0)*6.0; p.y+=u_time*p_speed*0.8; vec2 cell=floor(p); vec2 f=fract(p)-0.5; float h=hash(cell); vec2 o=(vec2(hash(cell+1.0),hash(cell+2.0))-0.5)*0.5; o.x+=sin(u_time*1.5+h*6.0)*0.1; float s=0.25*p_size*(0.6+0.5*h); float d=heartSdf((f-o)/s+vec2(0.0,0.5)); float m=smoothstep(0.05,-0.05,d)*step(1.0-p_density,h); acc=mix(vec3(1.0,0.25,0.45),vec3(1.0,0.6,0.75),h)*m; al=m; return vec4(b.rgb*(1.0-al)+acc,max(b.a,al)); }`,
  },
  {
    id: 'confetti', name: 'Confettis', cat: 'Particules',
    params: [P('density', 'Densité', 0, 1, 0.6), SPEED],
    glsl: `vec4 effect(vec2 uv){ vec4 b=src(uv); vec3 col=vec3(0.); float al=0.0; for(int l=0;l<3;l++){ float fl=float(l); vec2 p=uv*vec2(u_res.x/u_res.y,1.0)*(7.0+fl*5.0); p.y-=u_time*p_speed*(1.2+fl*0.4); vec2 cell=floor(p); vec2 f=fract(p)-0.5; float h=hash(cell+fl*11.0); vec2 o=(vec2(hash(cell+3.0),hash(cell+6.0))-0.5)*0.5; float a=u_time*(2.0+h*4.0)+h*10.0; vec2 q=mat2(cos(a),sin(a),-sin(a),cos(a))*(f-o); q.y*=abs(cos(a*1.3))+0.2; float m=step(abs(q.x),0.08)*step(abs(q.y),0.05)*step(1.0-p_density,h); col=mix(col,hsv2rgb(vec3(h*5.0,0.8,1.0)),m); al=max(al,m); } return vec4(b.rgb*(1.0-al)+col*al,max(b.a,al)); }`,
  },
  {
    id: 'bokeh-lights', name: 'Lumières bokeh', cat: 'Particules',
    params: [P('density', 'Densité', 0, 1, 0.5), P('intensity', 'Intensité', 0, 1, 0.6), P('hue', 'Teinte', 0, 360, 40, 1)],
    glsl: `vec4 effect(vec2 uv){ vec4 b=src(uv); vec3 acc=vec3(0.); for(int l=0;l<2;l++){ float fl=float(l); vec2 p=uv*vec2(u_res.x/u_res.y,1.0)*(3.0+fl*2.0); p+=vec2(u_time*0.05,-u_time*0.08)*(1.0+fl); vec2 cell=floor(p); vec2 f=fract(p)-0.5; float h=hash(cell+fl*5.0); vec2 o=(vec2(hash(cell+1.0),hash(cell+8.0))-0.5)*0.6; float r=0.12+0.15*h; float d=length(f-o); float m=smoothstep(r,r-0.03,d)*(0.6+0.4*smoothstep(r*0.4,r,d)); acc+=hsv2rgb(vec3(p_hue/360.0+h*0.2-0.1,0.6,1.0))*m*step(1.0-p_density,h)*(0.5+0.5*sin(u_time+h*20.0)); } acc*=p_intensity; vec3 c=1.0-(1.0-rgbOf(b))*(1.0-clamp(acc,0.0,1.0)); float a=max(b.a,min(1.0,luma(acc))); return vec4(c*a,a); }`,
  },
  {
    id: 'bubbles', name: 'Bulles', cat: 'Particules',
    params: [P('density', 'Densité', 0, 1, 0.4), SPEED],
    glsl: `vec4 effect(vec2 uv){ vec4 b=src(uv); float acc=0.0; vec2 p=uv*vec2(u_res.x/u_res.y,1.0)*7.0; p.y+=u_time*p_speed*0.7; vec2 cell=floor(p); vec2 f=fract(p)-0.5; float h=hash(cell); vec2 o=(vec2(hash(cell+2.0),hash(cell+5.0))-0.5)*0.5; o.x+=sin(u_time*2.0+h*6.0)*0.08; float r=0.12+0.15*h; float d=length(f-o); float ring=smoothstep(0.02,0.0,abs(d-r))*0.8+smoothstep(r*0.5,0.0,length(f-o+vec2(r*0.35,-r*0.35)))*0.5; acc=ring*step(1.0-p_density,h); return vec4(b.rgb*(1.0-acc*0.5)+vec3(acc*0.9),max(b.a,acc)); }`,
  },
  {
    id: 'fireflies', name: 'Lucioles', cat: 'Particules',
    params: [P('density', 'Densité', 0, 1, 0.5), SPEED],
    glsl: `vec4 effect(vec2 uv){ vec4 b=src(uv); vec3 acc=vec3(0.); vec2 p=uv*vec2(u_res.x/u_res.y,1.0)*9.0; vec2 cell=floor(p); vec2 f=fract(p)-0.5; float h=hash(cell); vec2 o=vec2(sin(u_time*p_speed*(0.5+h)+h*6.0),cos(u_time*p_speed*(0.7+h)+h*3.0))*0.3; float d=length(f-o); float g=0.015/(d*d+0.015)*0.08*(0.5+0.5*sin(u_time*3.0+h*30.0)); acc=vec3(1.0,0.9,0.4)*g*step(1.0-p_density,h); vec3 c=rgbOf(b)+acc; float a=max(b.a,min(1.0,luma(acc))); return withRgb(c,a); }`,
  },


  // ---------- Animés (v0.6) ----------
  {
    id: 'fireworks', name: "Feux d'artifice", cat: 'Particules',
    params: [P('density', 'Nombre', 0, 1, 0.6), SPEED, P('size', 'Taille', 0.3, 2, 1)],
    glsl: `vec4 effect(vec2 uv){ vec4 b=src(uv); float ar=u_res.x/u_res.y; vec2 q=uv*vec2(ar,1.0); vec3 acc=vec3(0.); for(int i=0;i<5;i++){ float fi=float(i); if(fi>=1.0+p_density*4.0) break; float per=1.6+hash(vec2(fi,3.0)); float tt=u_time*p_speed+fi*0.73; float n=floor(tt/per); float ph=fract(tt/per); vec2 c=vec2((0.15+0.7*hash(vec2(fi,n)))*ar,0.15+0.35*hash(vec2(n,fi+7.0))); vec3 col=hsv2rgb(vec3(hash(vec2(fi+n,1.0)),0.7,1.0)); float r=ph*0.28*p_size; for(int k=0;k<24;k++){ float a=float(k)*0.2618+hash(vec2(fi,n))*6.28; vec2 pp=c+vec2(cos(a),sin(a))*r+vec2(0.0,ph*ph*0.08); float d=length(q-pp); acc+=col*0.00015/(d*d+0.00006)*(1.0-ph)*(1.0-ph); } } acc=clamp(acc,0.0,1.0); vec3 c=1.0-(1.0-rgbOf(b))*(1.0-acc); return withRgb(c,max(b.a,luma(acc))); }`,
  },
  {
    id: 'petals', name: 'Pétales qui tombent', cat: 'Particules',
    params: [P('density', 'Densité', 0, 1, 0.5), SPEED, P('hue', 'Teinte', 0, 360, 340, 1)],
    glsl: `vec4 effect(vec2 uv){ vec4 b=src(uv); vec3 col=rgbOf(b); float al=b.a; for(int l=0;l<3;l++){ float fl=float(l); vec2 p=uv*vec2(u_res.x/u_res.y,1.0)*(5.0+fl*3.0); p.y-=u_time*p_speed*(0.6+fl*0.25); p.x+=sin(u_time*0.8+p.y*0.7+fl)*0.4; vec2 cell=floor(p); vec2 f=fract(p)-0.5; float h=hash(cell+fl*9.0); float a=u_time*(1.0+h*2.0)+h*6.28; vec2 r=mat2(cos(a),sin(a),-sin(a),cos(a))*(f-(vec2(hash(cell+2.0),hash(cell+3.0))-0.5)*0.5); r.x*=0.55+0.45*abs(sin(a*1.7)); float d=length(r*vec2(1.0,1.8)); float m=smoothstep(0.12,0.09,d)*step(1.0-p_density,h); vec3 pc=hsv2rgb(vec3(p_hue/360.0+h*0.05,0.35+0.2*h,1.0))*(0.85+0.15*r.y*5.0); col=mix(col,pc,m); al=max(al,m); } return withRgb(col,al); }`,
  },
  {
    id: 'shooting-stars', name: 'Étoiles filantes', cat: 'Particules',
    params: [P('density', 'Nombre', 0, 1, 0.5), SPEED],
    glsl: `vec4 effect(vec2 uv){ vec4 b=src(uv); float ar=u_res.x/u_res.y; vec2 q=uv*vec2(ar,1.0); vec3 acc=vec3(0.); for(int i=0;i<6;i++){ float fi=float(i); if(fi>=1.0+p_density*5.0) break; float per=2.5+hash(vec2(fi,1.0))*2.0; float tt=u_time*p_speed+fi*1.37; float n=floor(tt/per); float ph=fract(tt/per)*2.0; if(ph>1.0) continue; vec2 s=vec2(hash(vec2(n,fi))*ar*1.2,hash(vec2(fi,n+3.0))*0.4); vec2 dir=normalize(vec2(-1.0,0.45)); vec2 head=s+dir*ph*0.9; vec2 d=q-head; float along=dot(d,-dir); float across=length(d+dir*along); float tail=step(0.0,along)*smoothstep(0.25,0.0,along)*smoothstep(0.004,0.0,across); float glow=0.0004/(dot(d,d)+0.0004); acc+=vec3(1.0,0.95,0.8)*(tail*0.9+glow)*(1.0-ph); } acc=clamp(acc,0.0,1.0); vec3 c=1.0-(1.0-rgbOf(b))*(1.0-acc); return withRgb(c,max(b.a,luma(acc))); }`,
  },
  {
    id: 'code-rain', name: 'Pluie de code', cat: 'Particules',
    params: [P('density', 'Densité', 0, 1, 0.6), SPEED],
    glsl: `vec4 effect(vec2 uv){ vec4 b=src(uv); vec2 g=vec2(u_res.x/u_res.y,1.0)*vec2(48.0,32.0); vec2 p=uv*g; float col=floor(p.x); float h=hash(vec2(col,1.0)); float y=p.y-u_time*p_speed*(6.0+h*10.0)-h*50.0; float cy=floor(y); float tr=fract(-y/(10.0+h*20.0)); float ch=step(0.5,hash(vec2(col,cy+floor(u_time*8.0*h))))*step(1.0-p_density,h); vec2 f=fract(p); float glyph=step(0.15,f.x)*step(f.x,0.85)*step(0.1,f.y)*step(f.y,0.9)*step(0.35,hash(floor(f*4.0)+vec2(col,cy))); float m=glyph*ch*pow(tr,2.0); vec3 c=rgbOf(b)*0.55+vec3(0.2,1.0,0.35)*m; return withRgb(c,max(b.a,m)); }`,
  },
  {
    id: 'disco', name: 'Lumières disco', cat: 'Lumière',
    params: [P('amount', 'Intensité', 0, 1, 0.6), SPEED],
    glsl: `vec4 effect(vec2 uv){ vec4 b=src(uv); float ar=u_res.x/u_res.y; vec2 q=(uv-vec2(0.5,0.0))*vec2(ar,1.0); vec3 acc=vec3(0.); for(int i=0;i<4;i++){ float fi=float(i); float a=sin(u_time*p_speed*(0.7+fi*0.3)+fi*1.7)*0.9; vec2 dir=vec2(sin(a),cos(a)); float along=dot(q,dir); float across=abs(dot(q,vec2(-dir.y,dir.x))); float beam=smoothstep(0.06+along*0.12,0.0,across)*step(0.0,along); acc+=hsv2rgb(vec3(fract(fi*0.27+u_time*0.1),0.8,1.0))*beam; } vec2 dots=fract(uv*vec2(ar,1.0)*14.0+vec2(u_time*0.3,0.0))-0.5; float sp=smoothstep(0.12,0.0,length(dots))*step(0.7,hash(floor(uv*vec2(ar,1.0)*14.0+vec2(u_time*0.3,0.0))+floor(u_time*3.0))); acc+=vec3(sp)*0.6; vec3 c=rgbOf(b)*(1.0-p_amount*0.35)+acc*p_amount*0.7; return withRgb(c,b.a); }`,
  },
  {
    id: 'camera-flash', name: "Flash d'appareil photo", cat: 'Lumière',
    params: [P('every', 'Toutes les (s)', 0.3, 5, 1.2), P('amount', 'Intensité', 0, 1, 0.9)],
    glsl: `vec4 effect(vec2 uv){ vec4 b=src(uv); float ph=fract(u_time/p_every); float f=exp(-ph*p_every*14.0)*p_amount; vec3 c=mix(rgbOf(b),vec3(1.0),f); return withRgb(c,b.a); }`,
  },
  {
    id: 'light-sweep', name: 'Reflet qui passe', cat: 'Lumière',
    params: [P('every', 'Toutes les (s)', 0.5, 6, 2), P('width', 'Largeur', 0.02, 0.4, 0.12), P('amount', 'Intensité', 0, 1, 0.6)],
    glsl: `vec4 effect(vec2 uv){ vec4 b=src(uv); float ph=fract(u_time/p_every); float pos=-0.4+ph*2.2; float d=abs((uv.x+uv.y*0.5)-pos); float m=smoothstep(p_width,0.0,d)*p_amount; vec3 c=rgbOf(b)+vec3(m)*0.8; return withRgb(c,b.a); }`,
  },
  {
    id: 'lightning', name: 'Éclairs', cat: 'Lumière',
    params: [P('amount', 'Intensité', 0, 1, 0.8), P('every', 'Toutes les (s)', 0.5, 6, 2.5)],
    glsl: `vec4 effect(vec2 uv){ vec4 b=src(uv); float n=floor(u_time/p_every); float ph=fract(u_time/p_every)*p_every; float on=step(ph,0.08)+step(0.14,ph)*step(ph,0.2); float x0=0.2+0.6*hash(vec2(n,2.0)); float x=x0; for(int i=0;i<8;i++){ float fi=float(i); if(uv.y*8.0>fi) x+=(hash(vec2(n,fi))-0.5)*0.12; } float bolt=smoothstep(0.012,0.0,abs(uv.x-x))*step(uv.y,0.5+0.4*hash(vec2(n,5.0))); vec3 c=rgbOf(b)*(1.0+on*p_amount*0.9)+vec3(0.8,0.85,1.0)*bolt*on*p_amount*1.5; return withRgb(c,b.a); }`,
  },
  {
    id: 'dreamy', name: 'Rêve (halo doux)', cat: 'Lumière',
    params: [P('amount', 'Intensité', 0, 1, 0.6), SPEED],
    glsl: `vec4 effect(vec2 uv){ vec4 b=src(uv); vec3 acc=vec3(0.); for(int i=0;i<16;i++){ float fi=float(i); float r=sqrt((fi+0.5)/16.0)*0.025; float th=fi*2.39996; acc+=rgbOf(src(uv+vec2(cos(th),sin(th))*r)); } acc/=16.0; vec3 c=rgbOf(b); vec3 glow=max(acc-0.55,0.0)*0.9; c=mix(c,acc,0.3*p_amount); c=c+glow*p_amount+vec3(0.05,0.02,0.07)*p_amount*(0.5+0.5*sin(u_time*p_speed)); c=mix(c,vec3(luma(c)),-0.08*p_amount); return withRgb(c,b.a); }`,
  },
  {
    id: 'film-burn', name: 'Brûlure de pellicule', cat: 'Glitch & rétro',
    params: [P('amount', 'Intensité', 0, 1, 0.7), SPEED],
    glsl: `vec4 effect(vec2 uv){ vec4 b=src(uv); float t=u_time*p_speed; float n=noise(uv*3.0+vec2(t*0.6,-t*0.4))*0.6+noise(uv*7.0-vec2(t,t*0.3))*0.4; float edge=smoothstep(0.35,1.0,max(uv.x, 1.0-uv.y)*0.6+n*0.6+0.2*sin(t*0.7)); vec3 burn=mix(vec3(1.0,0.45,0.1),vec3(1.0,0.95,0.7),n); vec3 c=1.0-(1.0-rgbOf(b))*(1.0-burn*edge*p_amount); return withRgb(c,b.a); }`,
  },
  {
    id: 'beat-flash', name: 'Flash au rythme', cat: 'Mouvement',
    params: [P('bpm', 'Battements / min', 60, 180, 120, 1), P('amount', 'Intensité', 0, 1, 0.5)],
    glsl: `vec4 effect(vec2 uv){ vec4 b=src(uv); float ph=fract(u_time*p_bpm/60.0); float f=exp(-ph*10.0)*p_amount; float z=1.0+f*0.06; vec4 s=src((uv-0.5)/z+0.5); vec3 c=mix(rgbOf(s),vec3(1.0),f*0.7); return withRgb(c,s.a); }`,
  },
  {
    id: 'rgb-beat', name: 'Couleurs décalées au rythme', cat: 'Mouvement',
    params: [P('bpm', 'Battements / min', 60, 180, 120, 1), P('amount', 'Intensité', 0, 1, 0.6)],
    glsl: `vec4 effect(vec2 uv){ float ph=fract(u_time*p_bpm/60.0); float k=exp(-ph*7.0)*p_amount*0.025; vec4 r=src(uv+vec2(k,0.0)); vec4 g=src(uv); vec4 bb=src(uv-vec2(k,0.0)); return vec4(r.r,g.g,bb.b,g.a); }`,
  },
  {
    id: 'spotlight', name: 'Projecteur', cat: 'Lumière',
    params: [P('size', 'Taille', 0.1, 0.8, 0.35), SPEED, P('dark', 'Obscurité', 0, 1, 0.75)],
    glsl: `vec4 effect(vec2 uv){ vec4 b=src(uv); float ar=u_res.x/u_res.y; vec2 c=vec2(0.5+0.3*sin(u_time*p_speed*0.7),0.5+0.2*sin(u_time*p_speed*1.1)); vec2 d=(uv-c)*vec2(ar,1.0); float m=smoothstep(p_size,p_size*0.6,length(d)); vec3 col=rgbOf(b)*mix(1.0-p_dark,1.15,m); return withRgb(col,b.a); }`,
  },

  // ---------- Mouvement ----------
  {
    id: 'shake', name: 'Tremblement de caméra', cat: 'Mouvement',
    params: [AMOUNT, P('speed', 'Vitesse', 1, 30, 10)],
    glsl: `vec4 effect(vec2 uv){ vec2 o=vec2(noise(vec2(u_time*p_speed,1.0)),noise(vec2(u_time*p_speed,9.0)))-0.5; float z=1.0+p_amount*0.06; return src((uv-0.5)/z+0.5+o*p_amount*0.05); }`,
  },
  {
    id: 'zoom-pulse', name: 'Pulsation (zoom)', cat: 'Mouvement',
    params: [AMOUNT, P('bpm', 'Battements / min', 30, 200, 120, 1)],
    glsl: `vec4 effect(vec2 uv){ float ph=fract(u_time*p_bpm/60.0); float z=1.0+p_amount*0.12*exp(-ph*6.0); return src((uv-0.5)/z+0.5); }`,
  },
  {
    id: 'slow-zoom', name: 'Zoom lent (Ken Burns)', cat: 'Mouvement',
    params: [P('amount', 'Zoom', 0, 1, 0.3), P('speed', 'Vitesse', 0.01, 1, 0.1), P('dx', 'Dérive X', -1, 1, 0.2), P('dy', 'Dérive Y', -1, 1, 0)],
    glsl: `vec4 effect(vec2 uv){ float k=min(u_time*p_speed,1.0); float z=1.0+p_amount*k; vec2 c=0.5+vec2(p_dx,p_dy)*0.1*k*p_amount; return src((uv-0.5)/z+c); }`,
  },
  {
    id: 'earthquake', name: 'Séisme', cat: 'Mouvement',
    params: [AMOUNT],
    glsl: `vec4 effect(vec2 uv){ float t=floor(u_time*30.0); vec2 o=(vec2(hash(vec2(t,1.0)),hash(vec2(t,2.0)))-0.5)*p_amount*0.06; float z=1.0+p_amount*0.07; vec4 c=src((uv-0.5)/z+0.5+o); vec4 r=src((uv-0.5)/z+0.5+o*1.6); return vec4(r.r,c.g,c.b,c.a); }`,
  },
  {
    id: 'echo', name: 'Écho (dédoublement)', cat: 'Mouvement',
    params: [AMOUNT, SPEED],
    glsl: `vec4 effect(vec2 uv){ vec2 o=vec2(sin(u_time*p_speed*3.0),cos(u_time*p_speed*2.0))*0.02*p_amount; vec4 a=src(uv); vec4 b=src(uv+o); vec4 c=src(uv-o); return a*0.6+b*0.2+c*0.2; }`,
  },

  // ---------- Cadre ----------
  {
    id: 'letterbox', name: 'Bandes cinéma', cat: 'Cadre',
    params: [P('size', 'Épaisseur', 0, 0.3, 0.12)],
    glsl: `vec4 effect(vec2 uv){ if(uv.y<p_size||uv.y>1.0-p_size) return vec4(0.0,0.0,0.0,1.0); return src(uv); }`,
  },
  {
    id: 'pillarbox', name: 'Bandes verticales', cat: 'Cadre',
    params: [P('size', 'Épaisseur', 0, 0.4, 0.15)],
    glsl: `vec4 effect(vec2 uv){ if(uv.x<p_size||uv.x>1.0-p_size) return vec4(0.0,0.0,0.0,1.0); return src(uv); }`,
  },
  {
    id: 'rounded', name: 'Coins arrondis', cat: 'Cadre',
    params: [P('radius', 'Rayon', 0, 0.5, 0.08)],
    glsl: `vec4 effect(vec2 uv){ float ar=u_res.x/u_res.y; vec2 p=(uv-0.5)*vec2(ar,1.0); vec2 h=vec2(ar,1.0)*0.5-p_radius; vec2 q=abs(p)-h; float d=length(max(q,0.0))+min(max(q.x,q.y),0.0)-p_radius; float m=smoothstep(0.002,-0.002,d); return src(uv)*m; }`,
  },
  {
    id: 'border', name: 'Bordure', cat: 'Cadre',
    params: [P('size', 'Épaisseur', 0, 0.1, 0.02), P('hue', 'Teinte', 0, 360, 0, 1), P('sat', 'Couleur (0 = blanc)', 0, 1, 0)],
    glsl: `vec4 effect(vec2 uv){ float ar=u_res.x/u_res.y; vec2 d=min(uv,1.0-uv); d.x*=ar; if(min(d.x,d.y)<p_size) return vec4(hsv2rgb(vec3(p_hue/360.0,p_sat,1.0)),1.0); return src(uv); }`,
  },
  {
    id: 'polaroid', name: 'Polaroïd', cat: 'Cadre',
    params: [P('size', 'Marge', 0.02, 0.15, 0.05)],
    glsl: `vec4 effect(vec2 uv){ float ar=u_res.x/u_res.y; float m=p_size; float mx=m/ar; if(uv.x<mx||uv.x>1.0-mx||uv.y<m||uv.y>1.0-m*3.0) return vec4(0.96,0.95,0.92,1.0); vec2 q=vec2((uv.x-mx)/(1.0-2.0*mx),(uv.y-m)/(1.0-4.0*m)); vec4 s=src(q); vec3 c=rgbOf(s)*vec3(1.04,1.0,0.92); return withRgb(c,1.0); }`,
  },
  {
    id: 'vignette-blur', name: 'Contour flou', cat: 'Cadre',
    params: [P('amount', 'Intensité', 0, 1, 0.6)],
    glsl: `vec4 effect(vec2 uv){ float ar=u_res.x/u_res.y; float b=smoothstep(0.3,0.75,distance(uv,vec2(0.5)))*p_amount*0.03; vec4 a=vec4(0.); for(int i=0;i<32;i++){ float fi=float(i); float r=sqrt((fi+0.5)/32.0)*b; float th=fi*2.39996; a+=src(uv+vec2(cos(th)/ar,sin(th))*r); } return a/32.0; }`,
  },
];

export const EFFECTS_BY_ID = new Map(EFFECTS.map((e) => [e.id, e]));

export function defaultEffectParams(def: EffectDef): Record<string, number> {
  return Object.fromEntries(def.params.map((p) => [p.k, p.def]));
}

export const EFFECT_HEADER = `#version 300 es
precision highp float;
in vec2 v_uv;
out vec4 o;
uniform sampler2D u_tex;
uniform vec2 u_res;
uniform float u_time;
uniform float u_p[8];
vec4 src(vec2 uv) { return texture(u_tex, vec2(uv.x, 1.0 - uv.y)); }
vec3 rgbOf(vec4 c) { return c.a > 0.0001 ? c.rgb / c.a : vec3(0.0); }
vec4 withRgb(vec3 rgb, float a) { return vec4(clamp(rgb, 0.0, 1.0) * a, a); }
float luma(vec3 c) { return dot(c, vec3(0.2126, 0.7152, 0.0722)); }
float hash(vec2 p) { p = fract(p * vec2(123.34, 456.21)); p += dot(p, p + 45.32); return fract(p.x * p.y); }
float noise(vec2 p) { vec2 i = floor(p); vec2 f = fract(p); vec2 u = f * f * (3.0 - 2.0 * f);
  return mix(mix(hash(i), hash(i + vec2(1.0, 0.0)), u.x), mix(hash(i + vec2(0.0, 1.0)), hash(i + vec2(1.0, 1.0)), u.x), u.y); }
vec3 hsv2rgb(vec3 c) { vec3 p = abs(fract(c.xxx + vec3(1.0, 2.0 / 3.0, 1.0 / 3.0)) * 6.0 - 3.0); return c.z * mix(vec3(1.0), clamp(p - 1.0, 0.0, 1.0), c.y); }
vec3 rgb2hsv(vec3 c) { vec4 K = vec4(0.0, -1.0 / 3.0, 2.0 / 3.0, -1.0); vec4 p = mix(vec4(c.bg, K.wz), vec4(c.gb, K.xy), step(c.b, c.g));
  vec4 q = mix(vec4(p.xyw, c.r), vec4(c.r, p.yzx), step(p.x, c.r)); float d = q.x - min(q.w, q.y); float e = 1.0e-10;
  return vec3(abs(q.z + (q.w - q.y) / (6.0 * d + e)), d / (q.x + e), q.x); }
`;

export function effectShader(def: EffectDef): string {
  const defines = def.params.map((p, i) => `#define p_${p.k} u_p[${i}]`).join('\n');
  return `${EFFECT_HEADER}${defines}\n${def.glsl}\nvoid main() { o = effect(v_uv); }\n`;
}
