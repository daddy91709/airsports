import type { CharacterId } from '@airsports/protocol';

interface GpuMesh {
  vao: WebGLVertexArrayObject;
  n: number;
  u16: boolean;
}

// [eyeY, eyeZ, eyeSpace, shY, shX, hipY, hipX, legLen]
const ANCHORS: Record<CharacterId, [number, number, number, number, number, number, number, number]> = {
  pizza:    [0.36, 0.118, 0.088, 0.32, 0.155, 0.07, 0.075, 0.34],
  burger:   [0.37, 0.286, 0.105, 0.22, 0.27,  0.03, 0.115, 0.33],
  nigiri:   [0.22, 0.2,   0.115, 0.18, 0.29,  0.03, 0.13,  0.33],
  gyoza:    [0.25, 0.194, 0.1,   0.21, 0.295, 0.03, 0.115, 0.33],
  carrot:   [0.41, 0.155, 0.082, 0.32, 0.135, 0.05, 0.068, 0.34],
  hotdog:   [0.42, 0.128, 0.076, 0.3,  0.195, 0.04, 0.095, 0.34],
  broccoli: [0.2,  0.132, 0.072, 0.22, 0.13,  0.03, 0.075, 0.33],
  onigiri:  [0.33, 0.175, 0.088, 0.23, 0.225, 0.03, 0.105, 0.33],
  fries:    [0.21, 0.13,  0.082, 0.21, 0.185, 0.03, 0.085, 0.33],
  soda:     [0.27, 0.198, 0.078, 0.24, 0.185, 0.03, 0.09,  0.33],
  bacon:      [0.34, 0.088, 0.072, 0.29, 0.148, 0.04, 0.078, 0.34],
  tomato:     [0.24, 0.258, 0.088, 0.2,  0.255, 0.03, 0.105, 0.33],
  toast:      [0.3,  0.1,   0.088, 0.23, 0.228, 0.04, 0.1,   0.33],
  strawberry: [0.285, 0.228, 0.084, 0.23, 0.216, 0.05, 0.082, 0.33],
};

const VS = `#version 300 es
layout(location=0)in vec3 p;layout(location=1)in vec3 n;layout(location=2)in vec3 c;
uniform mat4 uM;uniform mat3 uN;out vec3 vN,vC;
void main(){vN=normalize(uN*n);vC=c;gl_Position=uM*vec4(p,1.);}`;

const FS = `#version 300 es
precision mediump float;in vec3 vN,vC;uniform vec3 uT;uniform float uX,uE;out vec4 O;
void main(){vec3 N=normalize(vN),L=normalize(vec3(.45,.85,.75)),V=vec3(0,.38,.92);
vec3 b=mix(vC,uT,uX);float d=max(dot(N,L),0.),r=pow(1.-max(dot(N,V),0.),2.6)*.2;
O=vec4(pow(clamp(b*(.48+.26*N.y+d*.62+uE)+vec3(r*.75+pow(max(dot(N,normalize(L+V)),0.),24.)*.12),0.,1.),vec3(.4545)),1.);}`;

function mul(a: Float32Array, b: Float32Array, o: Float32Array): Float32Array {
  for (let c = 0; c < 4; c++) {
    const i = c * 4, b0 = b[i]!, b1 = b[i + 1]!, b2 = b[i + 2]!, b3 = b[i + 3]!;
    o[i] = a[0]! * b0 + a[4]! * b1 + a[8]! * b2 + a[12]! * b3;
    o[i + 1] = a[1]! * b0 + a[5]! * b1 + a[9]! * b2 + a[13]! * b3;
    o[i + 2] = a[2]! * b0 + a[6]! * b1 + a[10]! * b2 + a[14]! * b3;
    o[i + 3] = a[3]! * b0 + a[7]! * b1 + a[11]! * b2 + a[15]! * b3;
  }
  return o;
}

function trs(x: number, y: number, z: number, ry: number, rz: number, sx: number, sy: number, sz: number, o: Float32Array): Float32Array {
  const cy = Math.cos(ry), syr = Math.sin(ry), cz = Math.cos(rz), szr = Math.sin(rz);
  o[0] = cy * cz * sx; o[1] = szr * sx; o[2] = -syr * cz * sx; o[3] = 0;
  o[4] = -cy * szr * sy; o[5] = cz * sy; o[6] = syr * szr * sy; o[7] = 0;
  o[8] = syr * sz; o[9] = 0; o[10] = cy * sz; o[11] = 0;
  o[12] = x; o[13] = y; o[14] = z; o[15] = 1;
  return o;
}

function hexLin(h: string): [number, number, number] {
  const s = h.replace('#', '');
  return [0, 2, 4].map((i) => Math.pow(parseInt(s.slice(i, i + 2), 16) / 255, 2.2)) as [number, number, number];
}

export class CharacterPreview3D {
  private gl: WebGL2RenderingContext | null;
  private prog: WebGLProgram | null = null;
  private loc!: Record<string, WebGLUniformLocation | null>;
  private cache = new Map<CharacterId, GpuMesh>();
  private loading = new Set<CharacterId>();
  private sph!: GpuMesh;
  private cyl!: GpuMesh;
  private disc!: GpuMesh;
  private charId: CharacterId;
  private theme: [number, number, number];
  private yaw = 0;
  private vel = 0;
  private drag = false;
  private lastX = 0;
  private greet = 1;
  private t = 0;
  private raf = 0;
  private lastMs = 0;
  private dead = false;
  private vp = new Float32Array(16);
  private body = new Float32Array(16);
  private lm = new Float32Array(16);
  private wm = new Float32Array(16);
  private mvp = new Float32Array(16);
  private nm = new Float32Array(9);

  constructor(private readonly cv: HTMLCanvasElement, initChar: CharacterId, hex: string) {
    this.charId = initChar;
    this.theme = hexLin(hex);
    this.gl = cv.getContext('webgl2', { antialias: true, alpha: true, premultipliedAlpha: false });
    if (this.gl) {
      this.setup(this.gl);
      this.load(initChar);
      cv.addEventListener('pointerdown', (e) => {
        e.preventDefault();
        cv.setPointerCapture(e.pointerId);
        this.drag = true; this.lastX = e.clientX; this.vel = 0;
      });
      cv.addEventListener('pointermove', (e) => {
        if (!this.drag) return;
        const d = (e.clientX - this.lastX) * 0.016;
        this.lastX = e.clientX; this.yaw += d; this.vel = d;
      });
      const up = () => { this.drag = false; };
      cv.addEventListener('pointerup', up);
      cv.addEventListener('pointercancel', up);
      this.lastMs = performance.now();
      this.raf = requestAnimationFrame(this.loop);
    }
  }

  private setup(gl: WebGL2RenderingContext): void {
    const mkS = (ty: number, src: string) => { const s = gl.createShader(ty)!; gl.shaderSource(s, src); gl.compileShader(s); return s; };
    const p = gl.createProgram()!;
    gl.attachShader(p, mkS(gl.VERTEX_SHADER, VS));
    gl.attachShader(p, mkS(gl.FRAGMENT_SHADER, FS));
    gl.linkProgram(p); gl.useProgram(p); this.prog = p;
    this.loc = Object.fromEntries(['uM', 'uN', 'uT', 'uX', 'uE'].map((k) => [k, gl.getUniformLocation(p, k)]));
    this.sph = this.mkSph(gl);
    this.cyl = this.mkCyl(gl);
    this.disc = this.mkDisc(gl);
    gl.enable(gl.DEPTH_TEST);
    gl.clearColor(0, 0, 0, 0);
  }

  private mkMesh(gl: WebGL2RenderingContext, v: BufferSource, stride: number, idx: BufferSource, count: number, u16: boolean): GpuMesh {
    const vao = gl.createVertexArray()!; gl.bindVertexArray(vao);
    const vb = gl.createBuffer()!; gl.bindBuffer(gl.ARRAY_BUFFER, vb); gl.bufferData(gl.ARRAY_BUFFER, v, gl.STATIC_DRAW);
    for (let i = 0; i < 3; i++) { gl.enableVertexAttribArray(i); gl.vertexAttribPointer(i, 3, gl.FLOAT, false, stride, i * 12); }
    const ib = gl.createBuffer()!; gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, ib); gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, idx, gl.STATIC_DRAW);
    gl.bindVertexArray(null);
    return { vao, n: count, u16 };
  }

  private mkSph(gl: WebGL2RenderingContext): GpuMesh {
    const v: number[] = [], idx: number[] = [], S = 10, R = 8;
    for (let r = 0; r <= R; r++) {
      const th = (r / R) * Math.PI, st = Math.sin(th), ct = Math.cos(th);
      for (let s = 0; s <= S; s++) {
        const ph = (s / S) * Math.PI * 2, x = st * Math.cos(ph), z = st * Math.sin(ph);
        v.push(x, ct, z, x, ct, z, 1, 1, 1);
      }
    }
    for (let r = 0; r < R; r++) for (let s = 0; s < S; s++) {
      const a = r * (S + 1) + s, b = a + S + 1;
      idx.push(a, a + 1, b, a + 1, b + 1, b);
    }
    return this.mkMesh(gl, new Float32Array(v), 36, new Uint16Array(idx), idx.length, true);
  }

  private mkCyl(gl: WebGL2RenderingContext): GpuMesh {
    const v: number[] = [], idx: number[] = [], S = 8;
    for (let i = 0; i <= S; i++) {
      const a = (i / S) * Math.PI * 2, x = Math.cos(a), z = Math.sin(a);
      v.push(x, 0, z, x, 0, z, 1, 1, 1, x, 1, z, x, 0, z, 1, 1, 1);
    }
    for (let i = 0; i < S; i++) {
      const a = i * 2;
      idx.push(a, a + 2, a + 1, a + 1, a + 2, a + 3);
    }
    return this.mkMesh(gl, new Float32Array(v), 36, new Uint16Array(idx), idx.length, true);
  }

  private mkDisc(gl: WebGL2RenderingContext): GpuMesh {
    const v: number[] = [0, 0, 0, 0, 1, 0, 1, 1, 1], idx: number[] = [], S = 24;
    for (let i = 0; i <= S; i++) { const a = (i / S) * Math.PI * 2; v.push(Math.cos(a), 0, Math.sin(a), 0, 1, 0, 1, 1, 1); }
    for (let i = 1; i <= S; i++) idx.push(0, i + 1, i);
    return this.mkMesh(gl, new Float32Array(v), 36, new Uint16Array(idx), idx.length, true);
  }

  private load(id: CharacterId): void {
    if (!this.gl || this.cache.has(id) || this.loading.has(id)) return;
    this.loading.add(id);
    fetch(`${import.meta.env.BASE_URL}characters/${id}.glb`)
      .then((r) => r.arrayBuffer())
      .then((buf) => {
        if (this.dead || !this.gl) return;
        const dv = new DataView(buf), jl = dv.getUint32(12, true);
        const j = JSON.parse(new TextDecoder().decode(new Uint8Array(buf, 20, jl)));
        const bo = 28 + jl, pr = j.meshes[0].primitives[0];
        const ia = j.accessors[pr.indices], iv = j.bufferViews[ia.bufferView];
        const pv = j.bufferViews[j.accessors[pr.attributes.POSITION].bufferView];
        this.cache.set(
          id,
          this.mkMesh(
            this.gl,
            new Uint8Array(buf, bo + (pv.byteOffset || 0), pv.byteLength),
            pv.byteStride || 36,
            new Uint8Array(buf, bo + (iv.byteOffset || 0) + (ia.byteOffset || 0), ia.count * 2),
            ia.count,
            ia.componentType === 5123,
          ),
        );
      })
      .catch(() => {})
      .finally(() => this.loading.delete(id));
  }

  public setCharacter(id: CharacterId, wave = true): void {
    this.charId = id; this.yaw = 0; this.vel = 0;
    this.load(id);
    if (wave) this.greet = 1;
  }
  public setThemeHex(hex: string): void { this.theme = hexLin(hex); }
  public getState() { return { characterId: this.charId, yaw: this.yaw, greetingActive: this.greet > 0.05, meshLoaded: this.cache.has(this.charId) }; }

  private draw(m: GpuMesh, mat: Float32Array, r: number, g: number, b: number, mix: number, em = 0): void {
    const gl = this.gl!;
    mul(this.vp, mat, this.mvp);
    this.nm[0] = mat[0]!; this.nm[1] = mat[1]!; this.nm[2] = mat[2]!;
    this.nm[3] = mat[4]!; this.nm[4] = mat[5]!; this.nm[5] = mat[6]!;
    this.nm[6] = mat[8]!; this.nm[7] = mat[9]!; this.nm[8] = mat[10]!;
    gl.uniformMatrix4fv(this.loc['uM']!, false, this.mvp);
    gl.uniformMatrix3fv(this.loc['uN']!, false, this.nm);
    gl.uniform3f(this.loc['uT']!, r, g, b);
    gl.uniform1f(this.loc['uX']!, mix);
    gl.uniform1f(this.loc['uE']!, em);
    gl.bindVertexArray(m.vao);
    gl.drawElements(gl.TRIANGLES, m.n, m.u16 ? gl.UNSIGNED_SHORT : gl.UNSIGNED_INT, 0);
  }

  private drawBodySphere(x: number, y: number, z: number, sx: number, sy: number, sz: number, r: number, g: number, b: number, em = 0): void {
    trs(x, y, z, 0, 0, sx, sy, sz, this.lm);
    mul(this.body, this.lm, this.wm);
    this.draw(this.sph, this.wm, r, g, b, 1, em);
  }

  private drawSegment(ax: number, ay: number, az: number, bx: number, by: number, bz: number, rad: number): void {
    const dx = bx - ax, dy = by - ay, dz = bz - az;
    const len = Math.hypot(dx, dy, dz) || 0.001;
    // Build orthonormal basis aligning local +Y along (dx, dy, dz)
    const uyx = dx / len, uyy = dy / len, uyz = dz / len;
    const rx = Math.abs(uyz) < 0.9 ? 0 : 1, rz = Math.abs(uyz) < 0.9 ? 1 : 0;
    let xx = uyy * rz, xy = uyz * rx - uyx * rz, xz = -uyy * rx;
    const xl = Math.hypot(xx, xy, xz) || 1; xx /= xl; xy /= xl; xz /= xl;
    const zx = xy * uyz - xz * uyy, zy = xz * uyx - xx * uyz, zz = xx * uyy - xy * uyx;
    this.lm[0] = xx * rad; this.lm[1] = xy * rad; this.lm[2] = xz * rad; this.lm[3] = 0;
    this.lm[4] = uyx * len; this.lm[5] = uyy * len; this.lm[6] = uyz * len; this.lm[7] = 0;
    this.lm[8] = zx * rad; this.lm[9] = zy * rad; this.lm[10] = zz * rad; this.lm[11] = 0;
    this.lm[12] = ax; this.lm[13] = ay; this.lm[14] = az; this.lm[15] = 1;
    mul(this.body, this.lm, this.wm);
    this.draw(this.cyl, this.wm, 0.015, 0.02, 0.03, 1);
  }

  private loop = (now: number): void => {
    if (this.dead || !this.gl || !this.prog) return;
    const dt = Math.min(0.05, Math.max(0.001, (now - this.lastMs) / 1000));
    this.lastMs = now; this.t += dt;
    if (!this.drag && Math.abs(this.vel) > 0.0005) { this.yaw += this.vel; this.vel *= 0.9; }
    if (this.greet > 0) this.greet = Math.max(0, this.greet - dt * 1.05);

    const gl = this.gl, dpr = Math.min(devicePixelRatio || 1, 2);
    const w = Math.max(1, Math.round(this.cv.clientWidth * dpr));
    const h = Math.max(1, Math.round(this.cv.clientHeight * dpr));
    if (this.cv.width !== w || this.cv.height !== h) { this.cv.width = w; this.cv.height = h; }
    gl.viewport(0, 0, w, h); gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);

    // Camera framed generously for tall characters (Fries/Soda/Carrot) + jump hop + pedestal
    const f = 1 / Math.tan(0.28), asp = w / h, n = 0.1, far = 20;
    const proj = new Float32Array([f / asp, 0, 0, 0, 0, f, 0, 0, 0, 0, (far + n) / (n - far), -1, 0, 0, (2 * far * n) / (n - far), 0]);
    const ex = 0, ey = 0.78, ez = 2.42, tx = 0, ty = 0.52, tz = 0;
    let zx = ex - tx, zy = ey - ty, zz = ez - tz; const zl = Math.hypot(zx, zy, zz); zx /= zl; zy /= zl; zz /= zl;
    let xx = zz, xz = -zx; const xl = Math.hypot(xx, xz); xx /= xl; xz /= xl;
    const view = new Float32Array([xx, zy * xz, zx, 0, 0, zz * xx - zx * xz, zy, 0, xz, -zy * xx, zz, 0, -(xx * ex + xz * ez), -(zy * xz * ex + (zz * xx - zx * xz) * ey - zy * xx * ez), -(zx * ex + zy * ey + zz * ez), 1]);
    mul(proj, view, this.vp);

    const [tr, tg, tb] = this.theme;
    this.draw(this.disc, trs(0, 0, 0, 0, 0, 0.44, 1, 0.44, this.wm), tr * 0.55 + 0.06, tg * 0.55 + 0.06, tb * 0.55 + 0.08, 1, 0.14);

    const [eyeY, eyeZ, eyeSp, shY, shX, hipY, hipX, legLen] = ANCHORS[this.charId] ?? ANCHORS.pizza;
    const gw = this.greet > 0 ? Math.sin(this.greet * Math.PI) : 0;
    const hop = gw * 0.09 + Math.sin(this.t * 2.6) * 0.012;
    const tilt = gw * Math.sin(this.t * 14) * 0.07;
    trs(0, legLen + hop, 0, this.yaw, tilt, 1 - gw * 0.03, 1 + gw * 0.05, 1 - gw * 0.03, this.body);

    const b = this.cache.get(this.charId);
    if (b) this.draw(b, this.body, 1, 1, 1, 0, 0.05);

    // Solid black legs & feet
    const fy = -legLen - hop * 0.35 + 0.034;
    for (const s of [-1, 1]) {
      this.drawSegment(s * hipX, hipY, 0, s * (hipX + 0.02), fy, 0.02, 0.026);
      this.drawBodySphere(s * (hipX + 0.02), fy, 0.048, 0.048, 0.034, 0.068, 0.015, 0.02, 0.03);
    }

    // Left arm & hand
    const lhY = shY - 0.13 + Math.sin(this.t * 2.6) * 0.014;
    this.drawSegment(-shX, shY, 0, -shX - 0.12, lhY, 0.04, 0.024);
    this.drawBodySphere(-shX - 0.12, lhY, 0.04, 0.044, 0.044, 0.044, 0.015, 0.02, 0.03);

    // Right arm & hand (waves cheerfully on greeting!)
    const wv = Math.sin(this.t * 16) * 0.08 * gw;
    const rhX = shX + 0.11 + wv;
    const rhY = this.greet > 0 ? shY + 0.06 + gw * 0.22 : shY - 0.11 + Math.sin(this.t * 2.6 + 1) * 0.014;
    this.drawSegment(shX, shY, 0, rhX, rhY, 0.05, 0.024);
    this.drawBodySphere(rhX, rhY, 0.05, 0.046, 0.046, 0.046, 0.015, 0.02, 0.03);

    // Flush sparkly eyes with cute periodic blink
    const bk = Math.sin(this.t * 0.9) > 0.985 ? 0.18 : 1;
    for (const s of [-1, 1]) {
      this.drawBodySphere(s * eyeSp, eyeY, eyeZ, 0.054, 0.064 * bk, 0.028, 0.96, 0.97, 1, 0.22);
      this.drawBodySphere(s * eyeSp, eyeY - 0.004, eyeZ + 0.02, 0.031, 0.039 * bk, 0.015, 0.012, 0.015, 0.022);
      this.drawBodySphere(s * eyeSp + 0.012, eyeY + 0.015 * bk, eyeZ + 0.032, 0.011, 0.013 * bk, 0.008, 1, 1, 1, 0.6);
    }

    this.raf = requestAnimationFrame(this.loop);
  };

  public dispose(): void {
    this.dead = true;
    if (this.raf) cancelAnimationFrame(this.raf);
    this.gl?.getExtension('WEBGL_lose_context')?.loseContext();
    this.gl = null;
  }
}
