/**
 * Shared field factories for the system's data models.
 */
const { NumberField, SchemaField } = foundry.data.fields;

/** An integer counter with a minimum and optional maximum. */
export function counter({ initial = 0, min = 0, max = null } = {}) {
  const opts = { required: true, nullable: false, integer: true, initial, min };
  if (max !== null) opts.max = max;
  return new NumberField(opts);
}

/**
 * A spendable pool of boost and kick points (attitude, turbo, hype).
 * `value` is what is still available this run; the maximum is derived.
 */
export function boostKickPool() {
  return new SchemaField({
    boost: new SchemaField({ value: counter() }),
    kick: new SchemaField({ value: counter() })
  });
}
