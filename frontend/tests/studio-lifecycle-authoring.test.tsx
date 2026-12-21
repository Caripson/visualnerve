import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { expect, it, vi } from 'vitest';
import { canRunBehavior } from '../src/behaviors/trust';
import { blankGraph } from '../src/model/types';
import { withStudioProject } from '../src/studio/authoring';
import {
  applyReviewedStudioBehaviorBinding,
  attachStudioBehavior,
  removeStudioBehaviorDefinition,
  reviewStudioBehaviorRemoval,
  saveStudioBehaviorDefinition,
  studioBehaviorBindingsForTarget,
} from '../src/studio/behavior-authoring';
import {
  matchingStudioCastTargets,
  studioCastBehaviors,
  studioScriptScope,
} from '../src/studio/cast-behaviors';
import { emptyStudioProject, getStudioProject } from '../src/studio/document';
import { StudioBehaviorDiagnostics } from '../src/studio/StudioBehaviorDiagnostics';
import { StudioBehaviorEditor } from '../src/studio/StudioBehaviorEditor';
import { StudioCastBehaviorAttachment } from '../src/studio/StudioCastPanel';

const intro = { id: crypto.randomUUID(), name: 'Intro', frameCount: 20 };
const outro = { ...intro, id: crypto.randomUUID(), name: 'Outro' };
const member = {
  id: crypto.randomUUID(),
  name: 'Bell',
  content: { kind: 'text' as const, text: 'Bell' },
};
const project = { ...emptyStudioProject(), scenes: [intro, outro], cast: [member] };
const scripts = [
  { scope: 'movie', event: 'movieStarted', target: { movie: true } },
  { scope: 'scene', event: 'sceneEntered', target: { sceneId: outro.id } },
  { scope: 'cast', event: 'castMessage', target: { castId: member.id } },
] as const;

it('offers only media events in the audio Cast editor and disallows attaching message-only scripts', () => {
  const saved = saveStudioBehaviorDefinition(
    withStudioProject(blankGraph('Scripts'), project),
    'cast',
    {
      id: crypto.randomUUID(),
      name: 'Messages',
      version: 4,
      source: 'on castMessage\nend',
    },
  );
  render(
    <StudioBehaviorEditor
      graph={saved}
      scope="cast"
      audioCast
      targetLabel="Tune"
      bindings={[]}
      onSaveDefinition={vi.fn()}
      onSaveAndAttach={vi.fn()}
    />,
  );
  expect(screen.queryByRole('option', { name: 'Messages' })).toBeNull();
  fireEvent.click(screen.getByRole('button', { name: 'New Behavior' }));
  const source = screen.getByLabelText('Visual Nerve Script · v4');
  expect(source).toHaveValue('on castCuePassed\nend');
  expect(screen.queryByRole('option', { name: 'castMessage' })).toBeNull();
  expect(screen.queryByRole('option', { name: 'keyDown' })).toBeNull();
  expect(screen.queryByRole('option', { name: 'keyUp' })).toBeNull();
  fireEvent.change(screen.getByLabelText('Starter event'), { target: { value: 'castMediaEnded' } });
  expect(source).toHaveValue('on castMediaEnded\nend');
  fireEvent.change(screen.getByLabelText('Name'), { target: { value: 'Sound' } });
  const attach = screen.getByRole('button', { name: 'Save and attach' });
  expect(attach).toBeEnabled();
  fireEvent.change(source, { target: { value: 'on castMessage\nend' } });
  expect(attach).toBeDisabled();
  expect(screen.getByRole('button', { name: 'Save source' })).toBeEnabled();
});

it('offers classic key starters only where the attachment can receive keyboard events', () => {
  render(
    <StudioBehaviorEditor
      graph={withStudioProject(blankGraph('Keyboard'), project)}
      scope="sprite"
      targetLabel="Cast"
      bindings={[]}
      sourceOnly={{ close: vi.fn() }}
      onSaveDefinition={vi.fn()}
    />,
  );
  const text = screen.getByLabelText('Visual Nerve Script · v4');
  for (const scope of ['sprite', 'frame', 'movie', 'cast']) {
    fireEvent.change(screen.getByLabelText('Script scope'), { target: { value: scope } });
    const starter = screen.getByLabelText('Starter event');
    for (const value of ['keyDown', 'keyUp']) {
      fireEvent.change(starter, { target: { value } });
      expect(text).toHaveValue(`on ${value}\nend`);
      expect(starter).toHaveValue(value);
    }
    expect(within(starter).getByRole('option', { name: scope + 'Key' })).toBeInTheDocument();
  }
  fireEvent.change(screen.getByLabelText('Script scope'), { target: { value: 'scene' } });
  expect(
    within(screen.getByLabelText('Starter event')).queryByRole('option', { name: /keyDown|keyUp/ }),
  ).toBeNull();
});

it('attaches one classic keyboard source to five distinct targets and checks every use on edits', () => {
  const sprite = {
    id: crypto.randomUUID(),
    name: 'Bell',
    castId: member.id,
    opacity: 1,
    transform: { xPx: 0, yPx: 0, widthPx: 80, heightPx: 40, rotationRad: 0 },
  };
  const channel = { id: crypto.randomUUID(), sceneId: intro.id, name: 'Bells' };
  const span = {
    id: crypto.randomUUID(),
    channelId: channel.id,
    spriteId: sprite.id,
    firstFrame: 0,
    endFrame: 10,
  };
  const start = withStudioProject(blankGraph('Keyboard'), {
    ...project,
    sprites: [sprite],
    channels: [channel],
    spans: [span],
  });
  const script = {
    id: crypto.randomUUID(),
    name: 'Keys',
    version: 4,
    source: 'on keyDown\n  put the key\nend keyDown\non keyUp\n  put the shiftDown\nend',
  };
  let graph = saveStudioBehaviorDefinition(start, 'movie', script);
  const targets = [
    { spriteId: sprite.id },
    { spanId: span.id },
    { castId: member.id },
    { sceneId: intro.id, frame: 2 },
    { movie: true },
  ] as const;
  for (const target of targets) graph = attachStudioBehavior(graph, target, script.id).graph;
  const restored = getStudioProject(graph)!;
  expect(studioScriptScope(script)).toBe('sprite');
  const [entry] = studioCastBehaviors(graph, restored);
  expect(entry.type).toBe('Sprite / Cast / Frame / Movie');
  expect(entry.attachScopes).toEqual(['sprite', 'cast', 'frame', 'movie']);
  expect(entry.acceptsAudio).toBe(false);
  expect(entry.uses).toHaveLength(5);
  for (const target of targets) {
    expect(studioBehaviorBindingsForTarget(restored, target)).toEqual([
      expect.objectContaining({ definitionId: script.id, enabled: false }),
    ]);
  }
  expect(() => attachStudioBehavior(graph, { sceneId: intro.id }, script.id)).toThrow(
    /keyboard handler/,
  );
  const movie = { ...script, source: script.source + '\non startMovie\n  put "intro"\nend' };
  expect(() => saveStudioBehaviorDefinition(graph, 'movie', movie)).toThrow(/scope/);
  const film = saveStudioBehaviorDefinition(start, 'movie', movie);
  expect(studioScriptScope(movie)).toBe('movie');
  expect(studioCastBehaviors(film, getStudioProject(film))[0].attachScopes).toEqual(['movie']);
  render(
    <StudioCastBehaviorAttachment
      project={restored}
      name={script.name}
      scopes={entry.attachScopes}
      selectedSpanId={span.id}
      onAttach={vi.fn()}
      onAttached={vi.fn()}
      close={vi.fn()}
    />,
  );
  const picker = screen.getByLabelText('Attach target');
  expect(picker).toHaveValue('span');
  expect(
    within(picker)
      .getAllByRole('option')
      .filter((opt) => !opt.hasAttribute('disabled'))
      .map((opt) => opt.textContent),
  ).toEqual(['Stage sprite', 'Score span', 'Cast member', 'Score frame', 'Movie']);
});

it.each(scripts)(
  'saves and reopens the exact $scope attachment without granting trust',
  ({ scope, event, target }) => {
    const definition = {
      id: crypto.randomUUID(),
      name: event,
      version: 4,
      source: `on ${event}\nend`,
    };
    const start = withStudioProject(blankGraph('Scripts'), project);
    const saved = saveStudioBehaviorDefinition(start, scope, definition);
    const { graph, bindingId } = attachStudioBehavior(saved, target, definition.id);
    const authored = getStudioProject(graph)!;
    const [binding] = studioBehaviorBindingsForTarget(authored, target);
    expect(binding).toMatchObject({ id: bindingId, definitionId: definition.id, enabled: false });
    expect(studioBehaviorBindingsForTarget(authored, { sceneId: intro.id })).toEqual([]);
    expect(studioBehaviorBindingsForTarget(authored, { sceneId: outro.id, frame: 0 })).toEqual([]);
    expect(studioScriptScope(definition)).toBe(scope);
    const [entry] = studioCastBehaviors(graph, authored);
    expect(entry.attachScopes).toEqual([scope]);
    expect(entry.target).toEqual({
      kind: scope,
      bindingId,
      ...(scope === 'scene' ? { sceneId: outro.id } : {}),
      ...(scope === 'cast' ? { castId: member.id } : {}),
    });
    expect(matchingStudioCastTargets(authored, authored).get(bindingId)?.target).toEqual(
      entry.target,
    );
    const reassigned = { ...project, sceneBehaviors: [{ ...binding, sceneId: intro.id }] };
    expect(matchingStudioCastTargets(reassigned, authored).has(bindingId)).toBe(false);
    expect(canRunBehavior(graph.diagram.id, definition)).toBe(false);
    if (scope === 'cast') {
      expect(studioBehaviorBindingsForTarget(authored, { movie: true })).toEqual([]);
      expect(() => attachStudioBehavior(graph, { movie: true }, definition.id, bindingId)).toThrow(
        /changed/,
      );
      expect(() =>
        attachStudioBehavior(saved, { castId: crypto.randomUUID() }, definition.id),
      ).toThrow(/Cast member/);
    }
    expect(() =>
      attachStudioBehavior(graph, { sceneId: intro.id }, definition.id, bindingId),
    ).toThrow(/changed/);
    expect(() =>
      saveStudioBehaviorDefinition(graph, 'frame', {
        ...definition,
        source: 'on frameEntered\nend',
      }),
    ).toThrow(/scope/);
    const review = reviewStudioBehaviorRemoval(graph, definition.id)!;
    expect(review[`${scope}Bindings`]).toEqual([binding]);
    const detached = applyReviewedStudioBehaviorBinding(graph, target, {
      kind: 'remove',
      definition,
      original: binding,
    });
    expect(studioBehaviorBindingsForTarget(getStudioProject(detached)!, target)).toEqual([]);
    const removed = removeStudioBehaviorDefinition(graph, definition.id);
    expect(studioBehaviorBindingsForTarget(getStudioProject(removed)!, target)).toEqual([]);
  },
);

it.each(scripts)(
  'offers a scoped $scope starter in Cast and only compatible attachment controls',
  async ({ scope, event, target }) => {
    const onSaveDefinition = vi.fn();
    const close = vi.fn();
    const draft = render(
      <StudioBehaviorEditor
        graph={withStudioProject(blankGraph('Scripts'), project)}
        scope="sprite"
        targetLabel="Cast"
        bindings={[]}
        sourceOnly={{ close }}
        onSaveDefinition={onSaveDefinition}
      />,
    );
    fireEvent.change(screen.getByLabelText('Script scope'), { target: { value: scope } });
    const source = `on ${scope === 'movie' ? 'startMovie' : event}\nend`;
    expect(screen.getByLabelText('Visual Nerve Script · v4')).toHaveValue(source);
    fireEvent.change(screen.getByLabelText('Name'), { target: { value: event } });
    fireEvent.click(screen.getByRole('button', { name: 'Save source' }));
    await waitFor(() => expect(close).toHaveBeenCalledOnce());
    expect(onSaveDefinition).toHaveBeenCalledWith(
      expect.objectContaining({ name: event, source }),
      scope,
      undefined,
    );
    draft.unmount();
    const onAttach = vi.fn().mockResolvedValue(undefined);
    render(
      <StudioCastBehaviorAttachment
        project={project}
        name={event}
        scopes={[scope]}
        onAttach={onAttach}
        onAttached={vi.fn()}
        close={vi.fn()}
      />,
    );
    expect(screen.getByLabelText('Attach target')).toHaveValue(scope);
    if (scope === 'cast')
      expect(screen.getByLabelText('Cast member for attachment')).toHaveValue(member.id);
    expect(screen.queryByLabelText('Frame for attachment')).toBeNull();
    if (scope === 'scene')
      fireEvent.change(screen.getByLabelText('Scene for attachment'), {
        target: { value: outro.id },
      });
    else expect(screen.queryByLabelText('Scene for attachment')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Attach Behavior' }));
    await waitFor(() => expect(onAttach).toHaveBeenCalledWith(target, expect.any(String)));
  },
);

it('infers the scope of each saved trial source and lists only its declared handlers', () => {
  const definitions = scripts.map(({ event }) => ({
    id: event,
    name: event,
    version: 4,
    source: `on ${event}\n  signal score "Ready"\nend`,
  }));
  render(
    <StudioBehaviorDiagnostics
      open
      definitions={definitions}
      project={project}
      onOpenTarget={vi.fn()}
    />,
  );
  fireEvent.click(screen.getByRole('button', { name: 'Handler trial' }));
  for (const { event, scope } of scripts) {
    fireEvent.change(screen.getByLabelText('Trial source'), {
      target: { value: `saved:${event}` },
    });
    expect(screen.getByLabelText('Trial scope')).toHaveValue(scope);
    expect(screen.getByLabelText('Trial event')).toHaveValue(event);
    fireEvent.click(screen.getByRole('button', { name: 'Run isolated trial' }));
    expect(screen.getByRole('status')).toHaveTextContent('Handler completed');
    expect(screen.getByRole('list', { name: 'Proposed effects' })).toHaveTextContent('Ready');
  }
});
