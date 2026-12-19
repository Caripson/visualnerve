import { studioTextSegments, type StudioTextRun } from '../behaviors/text-runs';

/** Keep the original text nodes and whitespace. The enclosing surface controls wrapping. */
export function StudioStyledText({
  text,
  runs,
  thumbnail,
}: {
  text: string;
  runs?: readonly StudioTextRun[];
  thumbnail?: boolean;
}) {
  if (!runs?.length) return text;
  return studioTextSegments(text, runs).map(({ text, style }, index) => {
    if (!style) return text;
    const { fontSizePx, ...appearance } = style;
    return (
      <span key={index} style={{ ...appearance, fontSize: thumbnail ? undefined : fontSizePx }}>
        {text}
      </span>
    );
  });
}
