# @dculus/form-renderer

Render [Dculus Forms](https://dculus.com) schemas as interactive, read-only previews
in any React 18 or 19 app. Used by the public template gallery at
dculus.com/forms/templates.

```tsx
import { TemplatePreview } from '@dculus/form-renderer';
import '@dculus/form-renderer/style.css';

<TemplatePreview
  formSchema={template.formSchema}
  cdnEndpoint="https://cdn.example.com"
  onSubmitAttempt={() => showUseTemplateCta()}
/>
```

- Nothing is ever submitted — Submit only calls `onSubmitAttempt`.
- Styles are bundled and scoped to `.dculus-form-renderer` (plus Radix popover
  layers), so they don't leak into the host page. Tailwind's global reset is not
  included.
- Per-form design tokens (`layout.tokens`: brand/surface color, heading/body font,
  corner radius, input and button style) are honored. They are applied as `--df-*`
  CSS variables on the renderer wrapper only, never on the host page. Fonts other
  than `inter` and `system` are fetched from Google Fonts (`fonts.googleapis.com`)
  through a single deduped `<link data-df-fonts>` in `document.head`; a host with a
  strict CSP must allow `fonts.googleapis.com` (style) and `fonts.gstatic.com` (font).
  A schema without tokens renders exactly as before.
- `layout.pageMode: 'cards'` renders one question per screen (since 0.4.0). The card form fills
  its container, with the layout code's image placement on the welcome, question and thank-you
  screens, so give the preview a height. Any other value, or none, renders the classic page view.
  Owner options under `layout.cards` (since 0.5.0, all optional): `autoAdvance` (default true),
  `showQuestionNumbers` (true), `progressStyle` (`'bar'` | `'fraction'` | `'none'`) and
  `showQuestionList` (false: a list of the questions to jump back to). `presentation` is still
  accepted but ignored.
- A schema without pages or a layout renders nothing (`isTemplateFormSchema` checks the shape).
- `react` and `react-dom` are peer dependencies; everything else is bundled.

Build: `pnpm --filter @dculus/form-renderer build` → `dist/index.js` + `dist/style.css`.
