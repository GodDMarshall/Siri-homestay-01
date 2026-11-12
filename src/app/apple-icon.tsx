import { ImageResponse } from 'next/og';
import {
  LEAF_PATHS,
  ROOF_PATH,
  ROOF_STROKE_WIDTH,
  STEM_PATH,
  STEM_STROKE_WIDTH,
} from '@/components/site/logo-paths';

// The home-screen icon for phones: the mark on the forest ground, drawn from the
// same paths as the logo. iOS rounds the corners itself, so the square is full-bleed.

export const size = { width: 180, height: 180 };
export const contentType = 'image/png';

const FOREST_950 = '#0d1712';
const PLASTER_50 = '#f7f3ea';
const BAMBOO_300 = '#e2cb7c';

export default function AppleIcon() {
  return new ImageResponse(
    <div
      style={{
        display: 'flex',
        width: '100%',
        height: '100%',
        alignItems: 'center',
        justifyContent: 'center',
        backgroundColor: FOREST_950,
      }}
    >
      <svg width="132" height="132" viewBox="0 0 48 48">
        <path
          d={ROOF_PATH}
          fill="none"
          stroke={PLASTER_50}
          strokeWidth={ROOF_STROKE_WIDTH}
          strokeLinecap="round"
          strokeLinejoin="round"
        />
        <path
          d={STEM_PATH}
          fill="none"
          stroke={BAMBOO_300}
          strokeWidth={STEM_STROKE_WIDTH}
          strokeLinecap="round"
        />
        {LEAF_PATHS.map((leaf) => (
          <path key={leaf} d={leaf} fill={BAMBOO_300} />
        ))}
      </svg>
    </div>,
    size,
  );
}
