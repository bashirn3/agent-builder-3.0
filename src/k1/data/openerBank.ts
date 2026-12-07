import type { Lang } from './language'

// K1's first message is built from vetted phrases, never free text: each language has a few ways to say
// each part, and every combination is a complete, correct opener. Hook Lab scores the combinations and the
// search keeps the best ones, so a generated opener cannot lose the station, the registration or the question.
// Add a phrase here and it takes part in the next search. Keep the tokens: they are filled per lead when sent.

export const SLOTS = ['greet', 'who', 'reason', 'ask', 'close'] as const
export type Slot = (typeof SLOTS)[number]
export type Recipe = Record<Slot, number>

const BANK: Record<Lang, Record<Slot, string[]>> = {
  fi: {
    greet: ['Hei!', 'Hei 👋', 'Moi!'],
    who: ['Täällä K1 Katsastus {{station}}.', 'K1 Katsastus {{station}} tässä.', 'Viestin lähettää K1 Katsastus {{station}}.'],
    reason: [
      'Autosi {{registration_number}} katsastusaika lähestyy tietojemme mukaan.',
      'Autosi {{registration_number}} katsastusaika lähestyy.',
      'Autosi {{registration_number}} pitäisi katsastaa pian.',
      'Autosi {{registration_number}} tulee katsastaa viimeistään {{due_date}} tietojemme mukaan.',
    ],
    ask: [
      'Haluatko, että etsin sinulle sopivan ajan?',
      'Haluaisitko, että etsin sinulle sopivan ajan?',
      'Etsitäänkö sinulle sopiva aika?',
      'Löydänkö sinulle sopivan ajan?',
    ],
    close: ['', ' 😊', ' 🙂'],
  },
  sv: {
    greet: ['Hej!', 'Hej 👋', 'Hallå!'],
    who: ['Det här är K1 Katsastus {{station}}.', 'K1 Katsastus {{station}} här.', 'Meddelandet kommer från K1 Katsastus {{station}}.'],
    reason: [
      'Din bil {{registration_number}} ska enligt våra uppgifter snart besiktigas.',
      'Besiktningen för din bil {{registration_number}} närmar sig.',
      'Din bil {{registration_number}} behöver besiktigas snart.',
      'Din bil {{registration_number}} ska besiktigas senast {{due_date}} enligt våra uppgifter.',
    ],
    ask: [
      'Vill du att jag hittar en passande tid åt dig?',
      'Skulle du vilja att jag hittar en passande tid åt dig?',
      'Ska jag hitta en passande tid åt dig?',
      'Vill du att jag letar upp en tid som passar dig?',
    ],
    close: ['', ' 😊', ' 🙂'],
  },
  en: {
    greet: ['Hi!', 'Hi 👋', 'Hello!'],
    who: ['This is K1 Katsastus {{station}}.', 'K1 Katsastus {{station}} here.', 'Greetings from K1 Katsastus {{station}}.'],
    reason: [
      'Your car {{registration_number}} is due for its inspection soon, according to our records.',
      'Your car {{registration_number}} is due for its inspection soon.',
      'Your car {{registration_number}} should be inspected soon.',
      'Your car {{registration_number}} needs to be inspected by {{due_date}}.',
    ],
    ask: [
      'Would you like me to find you a suitable time?',
      'Shall I find you a suitable time?',
      'Want me to find you a time that suits you?',
      'Can I find you a time?',
    ],
    close: ['', ' 😊', ' 🙂'],
  },
}

export const optionsIn = (lang: Lang, slot: Slot) => BANK[lang][slot].length

export const recipeKey = (recipe: Recipe) => SLOTS.map((slot) => recipe[slot]).join('.')

export function compose(lang: Lang, recipe: Recipe) {
  const bank = BANK[lang]
  const parts = SLOTS.map((slot) => bank[slot][recipe[slot]] ?? '')
  // The closing emoji sits right after the question; every other part is a sentence of its own.
  return `${parts[0]} ${parts[1]} ${parts[2]} ${parts[3]}${parts[4]}`
}

// The first round: spread over every phrase so each one is tried at least once.
export function seeds(lang: Lang, count = 8): Recipe[] {
  const out: Recipe[] = []
  for (let index = 0; index < count; index++) {
    const recipe = {} as Recipe
    SLOTS.forEach((slot, position) => { recipe[slot] = (index + position * 2 + Math.floor(index / 3)) % optionsIn(lang, slot) })
    out.push(recipe)
  }
  // The plainest wording is always one of the starting points.
  out[0] = { greet: 0, who: 0, reason: 0, ask: 0, close: 1 }
  return out
}

// Every opener one phrase away from this one.
export function neighbours(lang: Lang, recipe: Recipe): Recipe[] {
  const out: Recipe[] = []
  for (const slot of SLOTS) {
    for (let option = 0; option < optionsIn(lang, slot); option++) {
      if (option !== recipe[slot]) out.push({ ...recipe, [slot]: option })
    }
  }
  return out
}
