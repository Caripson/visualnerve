import { Field } from '../components/Field';

export const studioPlayerReviewPageSize = 100;

export function StudioPlayerReviewPagePicker({
  label,
  count,
  page,
  onChange,
}: {
  label: string;
  count: number;
  page: number;
  onChange: (page: number) => void;
}) {
  const pages = Math.ceil(count / studioPlayerReviewPageSize);
  if (pages <= 1) return null;
  return (
    <Field title={label}>
      <select value={page} onChange={(event) => onChange(Number(event.currentTarget.value))}>
        {Array.from({ length: pages }, (_, index) => (
          <option key={index} value={index}>
            {index * studioPlayerReviewPageSize + 1}–
            {Math.min((index + 1) * studioPlayerReviewPageSize, count)} of {count}
          </option>
        ))}
      </select>
    </Field>
  );
}
