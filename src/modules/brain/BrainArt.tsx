import type { IconProps } from "../types";

/** The Brain's picture on the Home screen: a brain seen from the front (two halves
 * with folds) with a few connected nodes, like a neural network. Drawn with the
 * text colour so it works in light and dark mode. */
export function BrainArt(props: IconProps) {
  return (
    <svg viewBox="0 0 100 100" fill="none" stroke="currentColor" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" {...props}>
      {/* the two halves */}
      <g strokeWidth="3">
        <path d="M50 20C41 12 25 14 21 28C11 31 8 46 16 54C12 65 20 78 32 76C38 85 48 83 50 77Z" />
        <path d="M50 20C59 12 75 14 79 28C89 31 92 46 84 54C88 65 80 78 68 76C62 85 52 83 50 77Z" />
      </g>
      {/* folds */}
      <g strokeWidth="2" opacity="0.7">
        <path d="M25 33C31 37 35 31 41 35" />
        <path d="M75 33C69 37 65 31 59 35" />
        <path d="M19 49C27 53 31 46 40 50" />
        <path d="M81 49C73 53 69 46 60 50" />
        <path d="M28 64C34 68 39 62 44 66" />
        <path d="M72 64C66 68 61 62 56 66" />
      </g>
      {/* the network: nodes joined by thin lines */}
      <g strokeWidth="1.6">
        <path d="M50 30L36 44L50 56L64 44ZM36 44L50 70L64 44M50 30L50 70" />
      </g>
      <g fill="currentColor" stroke="none">
        <circle cx="50" cy="30" r="3.2" />
        <circle cx="36" cy="44" r="3.2" />
        <circle cx="64" cy="44" r="3.2" />
        <circle cx="50" cy="56" r="3.2" />
        <circle cx="50" cy="70" r="3.2" />
      </g>
    </svg>
  );
}
