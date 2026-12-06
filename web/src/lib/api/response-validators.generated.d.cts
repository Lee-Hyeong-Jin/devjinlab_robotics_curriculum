declare const validators: Record<
  string,
  { empty: boolean; validate: ((value: unknown) => boolean) | null }
>

export = validators
