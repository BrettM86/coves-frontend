// Mount props a test can reassign after mounting, the way a parent that
// reuses a component instance passes it new props.
export function reactiveProps<Props extends Record<string, unknown>>(
  initial: Props,
): Props {
  const props = $state(initial)
  return props
}
