export function present<T>(value: T, name: string): NonNullable<T> {
  if (value === null || value === undefined) throw new Error(`${name} is missing`);
  return value;
}

export function itemAt<T>(items: ArrayLike<T>, index: number): NonNullable<T> {
  const item = items[index];
  if (item === null || item === undefined) throw new Error(`item ${index} of ${items.length} is missing`);
  return item;
}

export function firstRow<T>(rows: ArrayLike<T>): NonNullable<T> {
  return itemAt(rows, 0);
}
