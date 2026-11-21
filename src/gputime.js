// 성능 측정 때만 켜는 GPU 시간 재기(4단계 ②). EXT_disjoint_timer_query_webgl2로 렌더링 구간마다 질의를 하나 쓰고,
// 결과는 GPU가 끝낸 몇 프레임 뒤에 모은다. 꺼져 있으면(기본) 아무 일도 하지 않는다
export class GpuTimer {
  constructor(gl) { this.gl = gl; this.ext = gl.getExtension('EXT_disjoint_timer_query_webgl2'); this.on = false; this.pending = []; this.cur = null; this.frame = null; this.done = []; }
  beginFrame(id) { if (!this.on || !this.ext) return; this.frame = []; this.id = id; }
  mark(name) {
    if (!this.frame) return;
    const gl = this.gl, q = gl.createQuery();
    if (this.cur) gl.endQuery(this.ext.TIME_ELAPSED_EXT);
    gl.beginQuery(this.ext.TIME_ELAPSED_EXT, q); this.cur = q; this.frame.push([name, q]);
  }
  endFrame() {
    if (!this.frame) return;
    if (this.cur) { this.gl.endQuery(this.ext.TIME_ELAPSED_EXT); this.cur = null; }
    if (this.frame.length) this.pending.push({ id: this.id, qs: this.frame });
    this.frame = null;
    const gl = this.gl;
    while (this.pending.length) {
      const f = this.pending[0];
      if (!gl.getQueryParameter(f.qs[f.qs.length - 1][1], gl.QUERY_RESULT_AVAILABLE)) break;
      this.pending.shift();
      const parts = {}; let total = 0;
      for (const [n, q] of f.qs) { const ms = gl.getQueryParameter(q, gl.QUERY_RESULT) / 1e6; parts[n] = +((parts[n] || 0) + ms).toFixed(2); total += ms; gl.deleteQuery(q); }
      this.done.push([f.id, +total.toFixed(2), parts]);
    }
  }
}
