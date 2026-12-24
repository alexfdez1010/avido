/** The part of JSON Schema that the tools use, checked before a tool runs. */
export type Property = { description: string; default?: unknown } & (
  | { type: 'string'; enum?: readonly string[]; minLength?: number; maxLength?: number; pattern?: string }
  | { type: 'integer'; minimum: number; maximum: number }
  | { type: 'boolean' }
  | { type: 'array'; items: { type: 'integer'; minimum: number; maximum: number }; minItems: number; maxItems: number }
);
export type InputSchema = { type: 'object'; properties: Record<string, Property>; required?: readonly string[]; additionalProperties: false };
export type Input = Record<string, unknown>;

/** The arguments with their defaults, or what is wrong with them. */
export function readInput(schema: InputSchema, value: unknown): { input: Input } | { problem: string } {
  if (value !== undefined && (typeof value !== 'object' || value === null || Array.isArray(value))) return { problem: 'The arguments must be an object.' };
  const given = (value ?? {}) as Input;
  const input: Input = {};
  for (const name of Object.keys(given)) if (!Object.hasOwn(schema.properties, name)) return { problem: `There is no argument called ${name.slice(0, 60)}.` };
  for (const [name, property] of Object.entries(schema.properties)) {
    // Some clients send null for an argument they leave out.
    const argument = given[name] ?? property.default;
    if (argument === undefined) {
      if (schema.required?.includes(name)) return { problem: `${name} is required.` };
      continue;
    }
    const problem = check(property, argument);
    if (problem) return { problem: `${name} ${problem}.` };
    input[name] = argument;
  }
  return { input };
}

const inRange = (value: unknown, { minimum, maximum }: { minimum: number; maximum: number }) =>
  Number.isInteger(value) && (value as number) >= minimum && (value as number) <= maximum;

function check(property: Property, value: unknown): string | undefined {
  switch (property.type) {
    case 'boolean':
      return typeof value === 'boolean' ? undefined : 'must be true or false';
    case 'integer':
      return inRange(value, property) ? undefined : `must be a whole number from ${property.minimum} to ${property.maximum}`;
    case 'array':
      return Array.isArray(value) && value.length >= property.minItems && value.length <= property.maxItems && value.every((item) => inRange(item, property.items))
        ? undefined
        : `must have ${property.minItems} to ${property.maxItems} whole numbers from ${property.items.minimum} to ${property.items.maximum}`;
    case 'string':
      if (typeof value !== 'string') return 'must be text';
      if (property.enum && !property.enum.includes(value)) return `must be one of ${property.enum.join(', ')}`;
      if (value.length < (property.minLength ?? 0) || value.length > (property.maxLength ?? Infinity)) return `must have ${property.minLength ?? 0} to ${property.maxLength} characters`;
      return property.pattern && !new RegExp(property.pattern).test(value) ? 'does not have the right format' : undefined;
  }
}
