import { fireEvent, render, screen, within } from '@testing-library/react';
import { createRef, useState } from 'react';
import { expect, it } from 'vitest';
import { BehaviorCodeEditor } from '../src/behaviors/BehaviorSource';

it('offers scoped Studio calls on demand and keeps the caret in the new argument list', () => {
  const inputRef = createRef<HTMLTextAreaElement>();
  const prefix = 'property scores as list of number = []\non frameEntered\n  set scores to ';
  function Editor({ disabled }: { disabled?: boolean }) {
    const [value, setValue] = useState(prefix);
    return (
      <BehaviorCodeEditor
        inputRef={inputRef}
        studioScope="frame"
        version={4}
        value={value}
        maxLength={1024}
        disabled={disabled}
        onChange={setValue}
      />
    );
  }
  const { rerender, container } = render(<Editor />);
  const input = screen.getByRole('textbox', { name: 'Visual Nerve Script · v4' });
  expect(inputRef.current).toBe(input);
  fireEvent.change(input, { target: { value: prefix + 'ap' } });
  expect(screen.queryByRole('listbox')).toBeNull();
  fireEvent.keyDown(input, { key: ' ', code: 'Space', ctrlKey: true });
  expect(within(screen.getByRole('listbox')).getByRole('option')).toHaveTextContent('append()');
  fireEvent.keyDown(input, { key: 'Enter' });
  expect(input).toHaveValue(prefix + 'append()');
  expect(inputRef.current?.selectionStart).toBe(prefix.length + 'append('.length);
  expect(input).toHaveFocus();
  expect(container.querySelector('[data-token="function"]')).toHaveTextContent('append');
  rerender(<Editor disabled />);
  expect(input).toBeDisabled();
  expect(screen.getByRole('button', { name: 'Suggestions' })).toBeDisabled();
});
