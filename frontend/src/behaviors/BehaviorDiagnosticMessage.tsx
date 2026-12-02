import type { MouseEvent } from 'react';
import type { BehaviorDiagnostic } from './language';
import { BehaviorSourceLocationButton } from './BehaviorSource';

export function BehaviorDiagnosticMessage({
  diagnostic,
  sourceLink,
}: {
  diagnostic: BehaviorDiagnostic;
  sourceLink?: { name: string; open(event: MouseEvent<HTMLButtonElement>): void };
}) {
  return (
    <p className="behavior-diagnostic">
      {sourceLink ? (
        <BehaviorSourceLocationButton
          location={diagnostic}
          sourceName={sourceLink.name}
          onClick={sourceLink.open}
        />
      ) : (
        `Line ${diagnostic.line}, column ${diagnostic.column}`
      )}
      {' · '}
      {diagnostic.message}{' '}
      <a href="/help/behaviors/#troubleshoot-a-behavior" target="_blank" rel="noreferrer">
        Diagnostic help
      </a>
    </p>
  );
}
