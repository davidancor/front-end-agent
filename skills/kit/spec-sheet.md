# Spec sheet

One page for each `data-component` block in `components.html`. Save it as `<kit>/specs/<name>.md`. A developer builds the component from this page and `tokens.css` alone.

The measure style follows Dimensional Drawing (MIT, github.com/enesozturk/dimensional-drawing). Each component gets one page. Each measure is a number beside the name of the token that sets it. Each unknown is marked `[TBD]`.

## Where each value comes from

Read every value from the component's CSS in `components.html`. For a kit built from an app, read the app's component source. Write a value the CSS does not state, such as an auto height, as `[TBD]`. Never estimate one.

## The fields, in this order

1. Anatomy. Each part by name, marked required or optional.
2. Variants. Each size, style, and layout the kit defines, by the name `components.html` gives it.
3. States. The ones the component has, from default, hover, focus, active, disabled, loading, and error. List the ones it lacks.
4. Measures. Padding, gap, and radius for each variant, in px. Write the token that sets each one beside it. Name colors by token, never by hex code. A raw value in the CSS gets the token it matches by value, or "no token".
5. Character limit. The longest real value the component holds without clipping, counted in characters, from the app's data. `[TBD]` when the data has none. The `break` skill renders a string at this limit and one past it.
6. Room for translated text. Say whether the box wraps, grows, truncates, or clips when the text gets longer. Read it from `white-space`, `overflow`, and any fixed `width` or `height`. A fixed width that never wraps has "no room". A label that clips hurts the eyes, and the brain when the clipped word is the action.

## Example

The `.btn` rule in [the Vercel example kit](references/example-vercel/components.html), lines 213 to 262.

| Measure | Value | Token |
|---|---|---|
| padding | `8px 16px` | no token in the CSS. The values match `--space-2` and `--space-4` |
| gap | 8px | `--space-2` |
| radius | 6px | `--radius-sm` |
| ghost variant, side padding | 12px | `--space-3` |
| states | default, hover, focus | active, disabled, and loading are not styled |
