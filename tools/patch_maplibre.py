#!/usr/bin/env python3
"""Baut in app/vendor/maplibre-gl.js (4.7.1) das Ausblenden eines verdeckenden Bergs ein ("Durchblick").

Die App setzt map.painter.cut = {m: Abstand in Metern, band: weicher Rand in Metern, a, b: Neigung der Schnittebene}. Dann zeichnet MapLibre das Gelände so:
  Modus 0  alles ab diesem Abstand (der Hang dahinter)
  Modus 1  nähere Flächen nur dort, wo dahinter kein Gelände kommt (sonst wäre ein Loch in der Karte)
  Modus 2  Übergang: der Rand des ausgeblendeten Bergs läuft weich aus
Dieselbe Regel gilt für Tiefen- und Koordinatenbild (Antippen, Verdeckung von Symbolen), Beschriftungen und Häuser.
Ohne painter.cut rechnet MapLibre wie im Original. Aufruf: python3 tools/patch_maplibre.py ORIGINAL.js ZIEL.js
"""
import sys

src, dst = sys.argv[1], sys.argv[2]
s = open(src, encoding='utf-8').read()
if 'a2bCut' in s:
    sys.exit('schon angepasst')


def rep(old, new, n=1):
    global s
    c = s.count(old)
    if c != n:
        sys.exit(f'{c}x statt {n}x gefunden: {old[:90]}')
    s = s.replace(old, new)


# Hilfsfunktion: Uniform u_cut = (Abstand, Randbreite, Modus, Horizont als gl_FragCoord.y)
rep('function fa(t,e,i){const a=t.context,',
    'function a2bCut(t,m,css){const g=t.context.gl,c=t.cut,r=t.transform;if(!c||!(c.m>0)||!(r._pixelPerMeter>0))return g._cut=null,!1;'
    'const k=r._pixelPerMeter,h=(r.height-r.centerPoint.y+Math.tan(Math.PI/2-r._pitch)*r.cameraToCenterDistance)*t.pixelRatio/(css?devicePixelRatio:1);'
    'return g._cut2=[c.a||0,c.b||0],g._cut=[c.m*k,Math.max(1,c.band*k),m,h],!0}'
    'function fa(t,e,i){const a=t.context,')

# Jeder Zeichenaufruf bekommt u_cut (nur Programme, die es verwenden)
rep('if(t.program.set(this.program),t.setDepthMode(i)',
    'if(t.program.set(this.program),void 0===this._cl&&(this._cl=v.getUniformLocation(this.program,"u_cut")),'
    'this._cl&&(v.uniform4fv(this._cl,v._cut||[0,0,0,0]),void 0===this._ct&&(this._ct=v.getUniformLocation(this.program,"u_cut2")),this._ct&&v.uniform2fv(this._ct,v._cut2||[0,0])),t.setDepthMode(i)')

# v_sk > 0 = senkrechte Schürze am Kachelrand (mehrere hundert Meter tief, schließt Ritzen). Im aufgeschnittenen Berg wären
# sie als Wände zu sehen, darum bleiben sie nur beim Lückenfüllen (Modus 1).
FRAG = ('uniform highp vec4 u_cut;varying highp float v_w;varying highp float v_sk;float cutAlpha() {if (u_cut.x <= 0.0) return 1.0;'
        'if (u_cut.z < 0.5) {if (v_w < u_cut.x || v_sk > 0.001) discard;return 1.0;}'
        'if (v_w >= u_cut.x) discard;'
        'if (u_cut.z < 1.5) {if (gl_FragCoord.y > u_cut.w) discard;return 1.0;}'
        'float a=(v_w-u_cut.x)/u_cut.y+1.0;if (a <= 0.0 || v_sk > 0.001) discard;return a*a*(3.0-2.0*a);}')

# Geländeflächen
rep('terrain:me("uniform sampler2D u_texture;', 'terrain:me("' + FRAG + 'uniform sampler2D u_texture;')
rep('void main() {vec4 surface_color=texture2D(u_texture,v_texture_pos);',
    'void main() {float cut_a=cutAlpha();vec4 surface_color=texture2D(u_texture,v_texture_pos);')
rep('else {gl_FragColor=surface_color;}}"', 'else {gl_FragColor=surface_color;}gl_FragColor*=cut_a;}"')
rep('terrainDepth:me("varying float v_depth;', 'terrainDepth:me("' + FRAG + 'varying float v_depth;')
rep('void main() {gl_FragColor=pack(v_depth);}', 'void main() {cutAlpha();gl_FragColor=pack(v_depth);}')
rep('terrainCoords:me("precision mediump float;', 'terrainCoords:me("precision mediump float;' + FRAG)
rep('void main() {vec4 rgba=texture2D(u_texture,v_texture_pos);', 'void main() {cutAlpha();vec4 rgba=texture2D(u_texture,v_texture_pos);')
rep('gl_Position=u_matrix*vec4(a_pos3d.xy,ele-ele_delta,1.0);', 'gl_Position=u_matrix*vec4(a_pos3d.xy,ele-ele_delta,1.0);v_w=gl_Position.w+dot(u_cut2,gl_Position.xy);v_sk=a_pos3d.z;', 3)
rep('"attribute vec3 a_pos3d;uniform mat4 u_matrix;', '"attribute vec3 a_pos3d;varying highp float v_w;varying highp float v_sk;uniform mat4 u_matrix;', 3)

# Beschriftungen und Kreise auf dem ausgeblendeten Berg
rep('float calculate_visibility(vec4 pos) {\\n#ifdef TERRAIN3D\\n',
    '\\nuniform highp vec2 u_cut2;\\n#ifdef TERRAIN3D\\nuniform highp vec4 u_cut;\\n#endif\\nfloat calculate_visibility(vec4 pos) {\\n#ifdef TERRAIN3D\\nif (u_cut.x > 0.0 && pos.w + dot(u_cut2,pos.xy) < u_cut.x) return 0.0;\\n')
# Häuser
rep('fillExtrusion:me("varying vec4 v_color;void main() {gl_FragColor=v_color;',
    'fillExtrusion:me("uniform highp vec4 u_cut;varying highp float v_w;varying vec4 v_color;void main() {if (u_cut.x > 0.0 && v_w < u_cut.x) discard;gl_FragColor=v_color;')
rep('gl_Position=u_matrix*vec4(a_pos,t > 0.0 ? height : base,1);float colorvalue',
    'gl_Position=u_matrix*vec4(a_pos,t > 0.0 ? height : base,1);v_w=gl_Position.w+dot(u_cut2,gl_Position.xy);float colorvalue')
rep('varying vec4 v_color;\\n#pragma mapbox: define highp float base\\n#pragma mapbox: define highp float height\\n#pragma mapbox: define highp vec4 color\\nvoid main() {',
    'varying vec4 v_color;varying highp float v_w;\\n#pragma mapbox: define highp float base\\n#pragma mapbox: define highp float height\\n#pragma mapbox: define highp vec4 color\\nvoid main() {')

# Kartenbild: Hang dahinter, Lücken füllen, weicher Rand
rep('a.bindFramebuffer.set(null),a.viewport.set([0,0,t.width,t.height]);for(const h of i){const i=t.renderToTexture',
    'a.bindFramebuffer.set(null),a.viewport.set([0,0,t.width,t.height]);const cutN=a2bCut(t,0)?3:1,cutR=t.depthRangeFor3D;'
    'for(let cutI=0;cutI<cutN;cutI++){cutN>1&&a2bCut(t,cutI);const cutD=cutI===0?r:cutI===1?new Oi(s.LEQUAL,Oi.ReadWrite,[cutR[1],1]):new Oi(s.LEQUAL,Oi.ReadOnly,cutR),cutO=cutI===2?Fi.alphaBlended:o;'
    'for(const h of i){const i=t.renderToTexture')
rep('n.draw(a,s.TRIANGLES,r,Ui.disabled,o,ji.backCCW,p,c,"terrain",l.vertexBuffer,l.indexBuffer,l.segments);}}',
    'n.draw(a,s.TRIANGLES,cutD,Ui.disabled,cutO,ji.backCCW,p,c,"terrain",l.vertexBuffer,l.indexBuffer,l.segments);}}a2bCut(t,0);}')

# Tiefenbild
rep('a.clear({color:e.aM.transparent,depth:1});for(const e of l){const l=i.getTerrainData(e.tileID),c={u_matrix:t.transform.calculatePosMatrix(e.tileID.toUnwrapped()),u_ele_delta:i.getMeshFrameDelta(t.transform.zoom)};h.draw(a,s.TRIANGLES,r,',
    'a.clear({color:e.aM.transparent,depth:1});const cutN=a2bCut(t,0,1)?2:1;for(let cutI=0;cutI<cutN;cutI++){cutN>1&&a2bCut(t,cutI,1);const cutD=cutN>1?new Oi(s.LEQUAL,Oi.ReadWrite,cutI?[.99,1]:[0,.99]):r;'
    'for(const e of l){const l=i.getTerrainData(e.tileID),c={u_matrix:t.transform.calculatePosMatrix(e.tileID.toUnwrapped()),u_ele_delta:i.getMeshFrameDelta(t.transform.zoom)};h.draw(a,s.TRIANGLES,cutD,')
rep('c,l,"terrain",n.vertexBuffer,n.indexBuffer,n.segments);}a.bindFramebuffer.set(null)',
    'c,l,"terrain",n.vertexBuffer,n.indexBuffer,n.segments);}}a.bindFramebuffer.set(null)')
# Koordinatenbild (Antippen, Drehpunkt)
rep('i.coordsIndex=[];for(const e of h){const h=i.getTerrainData(e.tileID);',
    'i.coordsIndex=[];const cutN=a2bCut(t,0,1)?2:1;for(let cutI=0;cutI<cutN;cutI++){cutN>1&&a2bCut(t,cutI,1);const cutD=cutN>1?new Oi(s.LEQUAL,Oi.ReadWrite,cutI?[.99,1]:[0,.99]):r;'
    'for(const cutK of h.keys()){const e=h[cutK],cutT=i.getTerrainData(e.tileID);')
rep('u_terrain_coords_id:(255-i.coordsIndex.length)/255,u_texture:0,u_ele_delta:i.getMeshFrameDelta(t.transform.zoom)};c.draw(a,s.TRIANGLES,r,Ui.disabled,o,ji.backCCW,u,h,"terrain",n.vertexBuffer,n.indexBuffer,n.segments),i.coordsIndex.push(e.tileID.key);}',
    'u_terrain_coords_id:(255-cutK)/255,u_texture:0,u_ele_delta:i.getMeshFrameDelta(t.transform.zoom)};'
    'c.draw(a,s.TRIANGLES,cutD,Ui.disabled,o,ji.backCCW,u,cutT,"terrain",n.vertexBuffer,n.indexBuffer,n.segments),cutI||i.coordsIndex.push(e.tileID.key);}}a2bCut(t,0);')

# Kennzeichen für app.js (ältere Datei aus dem Handy-Speicher kann das Ausblenden noch nicht)
s = s.rstrip() + '\nif (typeof maplibregl !== "undefined") maplibregl.A2B_CUT = 1;\n'
open(dst, 'w', encoding='utf-8').write(s)
print('ok')
