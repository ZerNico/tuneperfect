import { createEffect, createRoot, flush } from "solid-js";
import { expect, it, vi } from "vitest";

import { createForm } from "./form";

it("updates the stable field API and selected form values, then unsubscribes on disposal", async () => {
  const fields: string[] = [];
  const values: string[] = [];
  const selector = vi.fn((state: { values: { name: string } }) => state.values.name);
  const { form, dispose } = createRoot((dispose) => {
    const form = createForm(() => ({ defaultValues: { name: "Pat" } }));
    form.Field({
      name: "name",
      children: (field) => {
        createEffect(
          () => field().state.value,
          (value) => {
            fields.push(value);
          },
        );
        return null;
      },
    });
    form.Subscribe({
      selector,
      children: (name) => {
        createEffect(name, (value) => {
          values.push(value);
        });
        return null;
      },
    });
    return { form, dispose };
  });
  const settle = async () => {
    await new Promise<void>((resolve) => setImmediate(resolve));
    flush();
  };
  try {
    await settle();
    expect(fields.at(-1)).toBe("Pat");
    expect(values.at(-1)).toBe("Pat");
    form.setFieldValue("name", "Lee");
    form.setFieldValue("name", "Sam");
    await settle();
    expect(fields.at(-1)).toBe("Sam");
    expect(values.at(-1)).toBe("Sam");
  } finally {
    dispose();
  }
  selector.mockClear();
  form.setFieldValue("name", "Gone");
  await settle();
  expect(selector).not.toHaveBeenCalled();
});
