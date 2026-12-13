/** "the fridge", "the front door", but "Viktor's rocket" and "the TV". */
export function the(name: string): string {
  if (/^[A-Z][a-z]+'s /.test(name)) return name;
  if (/^[A-Z]{2}/.test(name)) return `the ${name}`;
  return `the ${lowerFirst(name)}`;
}

export function lowerFirst(text: string): string {
  if (/^[A-Z][a-z]+'s /.test(text) || /^[A-Z]{2}/.test(text)) return text;
  return text.charAt(0).toLowerCase() + text.slice(1);
}

export function capitalise(text: string): string {
  return text.charAt(0).toUpperCase() + text.slice(1);
}

/** Fills `{name}` in an action's text with the object it is done to. */
export function fill(template: string, objectName: string | null): string {
  return template.replace('{name}', objectName ? the(objectName) : 'it');
}
