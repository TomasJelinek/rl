import type { LanguagePack } from '../../sim/talk/pack.ts';
import { EN_PATTERNS } from './en-patterns.ts';
import { EN_WORDS } from './en-words.ts';

/**
 * The English language pack (docs/design.md section 8.1): words, patterns
 * and names. The thoughts themselves belong to no language; another pack
 * would make the same family speak another one.
 */
export const EN: LanguagePack = {
  id: 'en',
  words: EN_WORDS,
  patterns: EN_PATTERNS,
  // What things are called out loud, where the label on them is too long for a mouth.
  names: {
    computer_desk: 'computer',
    game_console: 'console',
    storage_shelves: 'shelves',
    double_bed: 'bed',
    dining_table: 'table',
    'room:dining': 'dining room',
    'room:living': 'living room',
  },
  // The little words the grammar puts in by itself.
  functionWords: [
    'I', 'me', 'my', 'you', 'your', 'he', 'him', 'his', 'she', 'her', 'it', 'its', 'we', 'us', 'our', 'they', 'them', 'their',
    'this', 'that', 'there', 'the', 'a', 'an', 'some', 'any', 'no', 'not', 'and', 'but', 'or', 'so', 'because', 'if', 'then',
    'in', 'on', 'at', 'to', 'with', 'for', 'of', 'from', 'about', 'after', 'before',
    'be', 'am', 'is', 'are', 'was', 'were', 'been', 'being', 'have', 'has', 'had', 'do', 'does', 'did', 'done',
    'will', 'would', 'can', 'cannot', 'could', 'may', 'might', 'must', 'should', 'shall',
    'what', 'why', 'how', 'who', 'when', 'where', 'which', 'such', 'rather', 'instead', 'else', 'let', 'means', 'said', 'saw', 'told',
    'someone', 'something', 'nothing', 'everything', 'myself',
  ],
};
