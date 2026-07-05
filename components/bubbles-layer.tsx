/**
 * components/bubbles-layer.tsx
 *
 * Renders the rising air-bubble layer that floats behind every page.
 * Positions and timings are fixed so the server renders deterministic HTML
 * (avoids hydration mismatches from Math.random() on the client).
 *
 * Previously duplicated inline in the (app) and (shared) layouts; extracted
 * here so both import the same component.
 */

export function BubblesLayer() {
  // Pre-computed bubble configs: [left%, size-px, duration-s, delay-s]
  const bubbles: [number, number, number, number][] = [
    [4,  18, 14, -2],
    [10, 28, 19, -7],
    [17, 11, 12, -4],
    [23, 35, 22, -11],
    [29, 14, 16, -1],
    [35, 42, 25, -9],
    [41, 20, 13, -15],
    [48, 12, 18, -3],
    [54, 30, 21, -8],
    [60, 16, 14, -13],
    [66, 44, 26, -5],
    [72, 10, 11, -17],
    [78, 24, 20, -2],
    [84, 38, 23, -10],
    [90, 15, 15, -6],
    [95, 22, 17, -14],
    [7,  48, 28, -19],
    [45, 8,  10, -12],
    [58, 32, 24, -16],
    [82, 19, 13, -4],
  ];

  return (
    <div className="bubbles-layer" aria-hidden="true">
      {bubbles.map(([left, size, duration, delay], i) => (
        <div
          key={i}
          className="bubble"
          style={{
            left: `${left}%`,
            width:  `${size}px`,
            height: `${size}px`,
            animationDuration: `${duration}s`,
            animationDelay:    `${delay}s`,
          }}
        />
      ))}
    </div>
  );
}
