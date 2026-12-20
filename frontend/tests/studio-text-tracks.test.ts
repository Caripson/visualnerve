import { it, expect } from 'vitest';
import { parseStudioCaptions, studioCaptionsSource } from '../src/studio/text-tracks';
import { currentStudioTextCue } from '../src/studio/media-tracks';

it('round trips UTF-8 WebVTT with a BOM, multiline plain text and consecutive boundaries', () => {
  const cues = parseStudioCaptions(
    '\uFEFFWEBVTT\r\n\r\nNOTE metadata\r\n\r\nA\r\n00:00.001 --> 00:01.250\r\nFärjan\r\när klar.\r\n\r\n00:01.250 --> 00:02.000\r\n<i>Hej</i>',
    2000,
  );
  expect(parseStudioCaptions(studioCaptionsSource(cues), 2000)).toEqual(cues);
  expect(currentStudioTextCue(cues, 0)).toBeUndefined();
  expect(currentStudioTextCue(cues, 1)?.text).toBe('Färjan\när klar.');
  expect(currentStudioTextCue(cues, 1250)?.text).toBe('<i>Hej</i>');
  expect(currentStudioTextCue(cues, 2000)).toBeUndefined();
});
it('reads numbered SRT captions and rejects malformed, overlapping, out-of-range and empty input', () => {
  const timing = '00:00:00,100 --> 00:00:01,000';
  const one = '1\n' + timing + '\nJa';
  expect(parseStudioCaptions(one, 1000)).toEqual([{ startMs: 100, endMs: 1000, text: 'Ja' }]);
  for (const bad of [
    '',
    timing,
    one + '\n\n' + one,
    '00:00.000 --> 00:01.001\nA',
    one.replace('01,000', '00,100'),
    one + 'a'.repeat(512),
    'WEBVTT\n' + one,
    one.replace(',100', ',1'),
  ])
    expect(() => parseStudioCaptions(bad, 1000)).toThrow();
});
