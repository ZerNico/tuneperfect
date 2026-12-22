import * as v from "valibot";

/** The parts of a Valibot schema that say what it takes. */
interface SchemaNode {
  type: string;
  entries?: Record<string, SchemaNode>;
  items?: SchemaNode[];
  item?: SchemaNode;
  wrapped?: SchemaNode;
  options?: SchemaNode[] | readonly unknown[];
  literal?: unknown;
  pipe?: { type: string; requirement?: unknown }[];
}

const STRINGS = ["sample", "1990", "https://example.com/image.jpg"];
const NUMBERS = [1, 0, 0.5];

/** Leaves values out that a rule on the schema (a pattern, a range) doesn't allow. */
const valid = (node: SchemaNode, values: unknown[]) =>
  values.filter((value) => v.safeParse(node as unknown as v.GenericSchema, value).success);

/** The longest text and highest number still allowed: a limit that gets lower later breaks those first. */
function limits(node: SchemaNode): unknown[] {
  return (node.pipe ?? []).flatMap(({ type, requirement }) => {
    if (type === "max_length" && typeof requirement === "number" && node.type === "string")
      return ["x".repeat(requirement)];
    if (type === "max_value") return [requirement];
    return [];
  });
}

/** One value per part, then each part's other values in turn: every alternative occurs, without every combination. */
function combine<K extends PropertyKey>(parts: [K, unknown[]][]): Map<K, unknown>[] {
  const first = new Map(parts.map(([key, values]) => [key, values[0]]));
  return [first, ...parts.flatMap(([key, values]) => values.slice(1).map((value) => new Map(first).set(key, value)))];
}

const ABSENT = Symbol("absent");

/**
 * Example values for a schema that together show everything it allows: every variant, every option, every optional
 * field with and without a value.
 */
export function samples(schema: unknown): unknown[] {
  const node = schema as SchemaNode;
  switch (node.type) {
    case "string":
      return valid(node, [...valid(node, STRINGS).slice(0, 1), ...limits(node)]);
    case "number":
      return valid(node, [...valid(node, NUMBERS).slice(0, 1), ...limits(node)]);
    case "boolean":
      return [true, false];
    case "literal":
      return [node.literal];
    case "picklist":
      return [...node.options!];
    case "optional":
      return [...samples(node.wrapped), ABSENT];
    case "nullable":
      return [...samples(node.wrapped), null];
    case "variant":
    case "union":
      return node.options!.flatMap(samples);
    case "array":
      return valid(node, [...samples(node.item).map((item) => [item]), []]);
    case "tuple":
      return combine(node.items!.map((item, index) => [index, samples(item)])).map((values) => [...values.values()]);
    case "object":
      return combine(Object.entries(node.entries!).map(([key, entry]) => [key, samples(entry)])).map((values) =>
        Object.fromEntries([...values].filter(([, value]) => value !== ABSENT)),
      );
    default:
      throw new Error(`Add samples for the Valibot schema "${node.type}"`);
  }
}

/** Like `samples`, without the marker an optional schema on its own (an optional input) leaves. */
export const messages = (schema: unknown) => samples(schema).filter((value) => value !== ABSENT);
