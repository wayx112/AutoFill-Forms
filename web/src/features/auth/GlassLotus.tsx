/*
 * 登入畫面的玻璃蓮花：電腦版在左半邊，手機在上面。
 * 用向量圖畫：花瓣後面換成柔邊的光，看起來像隔著毛玻璃，不用 backdrop-filter，舊電腦也不會卡。
 */
const CX = 230
const CY = 286

/** 一片花瓣：底在原點、尖端朝上，w 是半寬、h 是高 */
function petal(w: number, h: number) {
  const p = (...xy: number[]) => xy.map((v, i) => (v * (i % 2 ? -h : w)).toFixed(1)).join(' ')
  return (
    `M0 0C${p(-0.62, 0.06, -1.12, 0.36, -0.86, 0.62)}C${p(-0.66, 0.82, -0.2, 0.93, 0, 1)}` +
    `C${p(0.2, 0.93, 0.66, 0.82, 0.86, 0.62)}C${p(1.12, 0.36, 0.62, 0.06, 0, 0)}Z`
  )
}

/** 由後往前疊：[角度, 半寬, 高] */
const PETALS = [
  [-74, 50, 176],
  [74, 50, 176],
  [-50, 56, 206],
  [50, 56, 206],
  [-25, 58, 226],
  [25, 58, 226],
  [0, 60, 240],
].map(([turn, w, h]) => ({ d: petal(w, h), transform: `translate(${CX} ${CY}) rotate(${turn})` }))

const shapes = PETALS.map((x) => <path key={x.transform} {...x} />)

export function GlassLotus() {
  return (
    <svg className="lotus" viewBox="50 34 360 284" aria-hidden="true">
      <defs>
        <linearGradient id="lo-sun" x1="0" y1="1" x2="1" y2="0">
          <stop stopColor="#e9a560" />
          <stop offset="1" stopColor="#e2787b" />
        </linearGradient>
        <radialGradient id="lo-rose">
          <stop stopColor="#e58f6e" />
          <stop offset=".42" stopColor="#e58f6e" stopOpacity=".82" />
          <stop offset="1" stopColor="#e58f6e" stopOpacity="0" />
        </radialGradient>
        <radialGradient id="lo-gold">
          <stop stopColor="#e9a560" />
          <stop offset=".4" stopColor="#e9a560" stopOpacity=".75" />
          <stop offset="1" stopColor="#e9a560" stopOpacity="0" />
        </radialGradient>
        <linearGradient id="lo-glass" x1=".2" y1="0" x2=".7" y2="1">
          <stop className="g1" />
          <stop className="g2" offset="1" />
        </linearGradient>
        <linearGradient id="lo-rim" x1="0" y1="0" x2="1" y2="1">
          <stop className="r1" />
          <stop className="r2" offset=".45" />
          <stop className="r3" offset="1" />
        </linearGradient>
        <clipPath id="lo-in">{shapes}</clipPath>
        <mask id="lo-out">
          <path fill="#fff" d="M0 0h460v360H0z" />
          {shapes}
        </mask>
      </defs>
      {/* 花瓣外面看到的是清楚的圓，隔著花瓣看到的是散開的光 */}
      <g mask="url(#lo-out)" fill="url(#lo-sun)">
        <circle cx="296" cy="112" r="74" />
        <circle cx="104" cy="178" r="38" />
      </g>
      <g clipPath="url(#lo-in)">
        <circle cx="292" cy="118" r="130" fill="url(#lo-rose)" />
        <circle cx="110" cy="184" r="80" fill="url(#lo-gold)" />
      </g>
      <g className="edge">{shapes}</g>
      <g fill="url(#lo-glass)" stroke="url(#lo-rim)" strokeWidth="1.4">
        {shapes}
      </g>
    </svg>
  )
}
