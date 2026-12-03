import type { StudioTemplateInfo } from './template-catalog';
import './template-guide.css';

export function StudioTemplateInstructions({ template }: { template: StudioTemplateInfo }) {
  return (
    <div className="studio-template-instructions">
      <p>{template.summary}</p>
      <dl>
        <dt>Assumptions</dt>
        <dd>{template.assumptions}</dd>
        <dt>Try it</dt>
        <dd>
          <ol>
            {template.steps.map((step) => (
              <li key={step}>{step}</li>
            ))}
          </ol>
        </dd>
        <dt>Expected result</dt>
        <dd>{template.result}</dd>
        <dt>Make it your own</dt>
        <dd>{template.edit}</dd>
      </dl>
      <details>
        <summary>From sketch to a shared Player package</summary>
        <ol>
          <li>
            Use Add image in Cast to bring in a sketch. Add two nodes in Charts and drag between
            their handles to connect them.
          </li>
          <li>
            Place an item from Cast on Stage. Add a scene and marker in Score, then use an
            Activation preset in the sprite’s Behaviors section to link it to the marker. Verify the
            saved source in Inspector.
          </li>
          <li>
            Place the sprite at a Score frame. Select its span and add a keyframe for position,
            color or opacity.
          </li>
          <li>
            Choose Window → Export Player package. Select your scene and choose Review package, then
            Open audience preview. Download Player package saves the reviewed version.
          </li>
        </ol>
      </details>
    </div>
  );
}
