import { encodeCode128 } from '../barcode'

// Draws a Code 128 barcode as a small picture (SVG). The code is also printed in words below it
// by the label, so a person can type it if the scanner cannot read it.
export default function Barcode({ value, height = 44 }) {
  const widths = encodeCode128(value)
  const quiet = 10
  let x = quiet
  const bars = []
  widths.forEach((width, index) => {
    if (index % 2 === 0) bars.push(<rect key={index} x={x} y="0" width={width} height={height} />)
    x += width
  })
  return (
    <svg className="barcode" role="img" aria-label={`Barcode ${value}`} viewBox={`0 0 ${x + quiet} ${height}`} preserveAspectRatio="none" shapeRendering="crispEdges">
      <rect x="0" y="0" width={x + quiet} height={height} fill="#fff" />
      <g fill="#000">{bars}</g>
    </svg>
  )
}
