import { ADVERTS } from '../src/data/actions.ts';
import { NOVAKS } from '../src/data/families.ts';
import { NOVAK_HOUSE } from '../src/data/maps/novak-house.ts';
import { OBJECT_TYPES } from '../src/data/objects.ts';

/**
 * The words that things bring with them from the data (docs/design.md
 * section 8.2): objects, rooms, what can be done, foods, hobbies and the
 * family. They can be talked about without a line in the word list.
 */
export function dataNames(): string[] {
  const names: string[] = [];
  for (const type of OBJECT_TYPES) names.push(type.name);
  for (const room of NOVAK_HOUSE.rooms) names.push(room.name);
  for (const actions of Object.values(ADVERTS)) {
    for (const action of actions) {
      names.push(action.label.replace('{name}', ''), action.doing.replace('{name}', ''));
      if (action.food) names.push(action.food);
      if (action.hobby) names.push(action.hobby);
    }
  }
  for (const person of NOVAKS) {
    names.push(person.name, person.surname, person.job, ...(person.speech?.pet ?? []), person.speech?.catchphrase ?? '');
    for (const wish of person.wishes ?? []) names.push(wish.label);
    for (const fear of person.fears ?? []) names.push(fear.label);
  }
  return names;
}
