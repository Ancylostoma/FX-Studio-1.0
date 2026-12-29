import { describe, expect, it } from 'vitest';
import { chosen, groupsNamed, meant, namedIn, speaksOfSeveral } from '../../src/services/groupNames.ts';

const g = (...names: string[]) => names.map((name, i) => ({ name, url: `https://www.facebook.com/groups/g${i}` }));
const names = (x: { name: string }[] | null | undefined) => x?.map((y) => y.name);
const mine = g('Revolico', 'REVOLICO HABANA 🇨🇺', 'Revolico Holguín compra y venta', 'RevolicoSantiago', 'Pokémon Latinoamérica', 'Ventas Holguín', 'Ventas Holguín y Gibara', 'Compra y Venta Bayamo');

describe('Which groups the person means', () => {
  it('a word is every group that has it, whatever accents, capitals or slips', () => {
    const all = ['Revolico', 'REVOLICO HABANA 🇨🇺', 'Revolico Holguín compra y venta', 'RevolicoSantiago'];
    for (const said of ['Revolico', 'los grupos de revolico', 'lso grupso de revolic']) expect(names(groupsNamed(said, mine)), said).toEqual(all);
    expect(groupsNamed('Revolcio', mine)).toHaveLength(3);
    for (const said of ['Pokemon', 'el grupo de pokenom', 'pokenom latinoamerica', 'grupo pokemón']) expect(names(groupsNamed(said, mine)), said).toEqual(['Pokémon Latinoamérica']);
  });

  it('a whole name of several words is that group, unless they ask for all the ones called like that', () => {
    expect(names(groupsNamed('Ventas Holguín', mine))).toEqual(['Ventas Holguín']);
    expect(names(groupsNamed('Ventas Holguín', mine, true))).toEqual(['Revolico Holguín compra y venta', 'Ventas Holguín', 'Ventas Holguín y Gibara']);
    expect(names(groupsNamed('Ventas Holguín oficial', mine))).toEqual(['Ventas Holguín']);
  });

  it('two names, every group, and nothing', () => {
    expect(names(groupsNamed('Pokemon y Bayamo', mine))).toEqual(['Pokémon Latinoamérica', 'Compra y Venta Bayamo']);
    expect(groupsNamed('todos mis grupos', mine)).toHaveLength(mine.length);
    expect(groupsNamed('Camagüey', mine)).toEqual([]);
    expect(groupsNamed('cosas', g('Casas en Cuba', 'Cosas usadas')).map((x) => x.name)).toEqual(['Cosas usadas']);
  });

  it('when they name several, the words of one do not speak for another', () => {
    const three = g('Ventas Holguín', 'Revolico Holguín', 'Pokémon Holguín');
    const pick = (n: number, text: string) => names(meant(three[n]!, text, three)?.groups);
    const order = 'publica en el grupo ventas holguín, en el de revolico y en el de pokemon';
    expect([0, 1, 2].map((n) => pick(n, order))).toEqual([['Ventas Holguín'], ['Revolico Holguín'], ['Pokémon Holguín']]);
    expect(pick(1, 'publica en el grupo de holguín')).toHaveLength(3);
  });

  it('knows if what was said fits other groups as well as the one that was picked', () => {
    const cards = g('Pokémon Latinoamérica', 'Pokémon Cuba', 'Pokémon Habana', 'Ventas Holguín');
    const pick = (n: number, text: string) => names(meant(cards[n]!, text, cards)?.groups);
    expect(pick(0, 'publica en el grupo de pokemon que vendo cartas')).toEqual(['Pokémon Latinoamérica', 'Pokémon Cuba', 'Pokémon Habana']);
    expect(pick(0, 'publica en el grupo pokenom latinoamerica que vendo cartas')).toEqual(['Pokémon Latinoamérica']);
    // Where they live is not the name of the group.
    expect(pick(2, 'publica en el grupo de pokemon que vendo cartas nuevas y que estoy en La Habana')).toHaveLength(3);
    // What they answered afterwards counts.
    expect(pick(0, 'publica en el de pokemon que vendo cartas\nen el de latinoamerica')).toEqual(['Pokémon Latinoamérica']);
    expect(pick(0, `Publícalo en: Pokémon Latinoamérica (${cards[0]!.url})`)).toEqual(['Pokémon Latinoamérica']);
    expect(pick(3, 'publica en mi grupo de cartas')).toBeUndefined();
    expect(names(meant(mine[0]!, 'revisa los grupos de revolico', mine)!.groups)).toHaveLength(4);
  });

  it('tells one from several', () => {
    for (const t of ['publica en los grupos de revolico', 'publica en todos los de revolico', 'en todos mis grupos de revolico', 'lso grupso de revolico', 'mira el de pokemon y los grupos de revolico']) expect(speaksOfSeveral(t, ['revolico']), t).toBe(true);
    for (const t of ['publica en el grupo de revolico', 'publica en revolico', 'mira los grupos de pokemon y publica en el de revolico', 'mis grupos de pokemon y el de revolico']) expect(speaksOfSeveral(t, ['revolico']), t).toBe(false);
  });

  it('knows when a text names a group that is not the one in front', () => {
    expect(names(namedIn('publica en el grupo de pokemon que vendo cartas', mine))).toEqual(['Pokémon Latinoamérica']);
    expect(names(namedIn('publica en Pokemon Latinoamerica que vendo cartas', mine))).toEqual(['Pokémon Latinoamérica']);
    // Selling something in Holguín, in the group that is open.
    expect(namedIn('publica aquí que vendo una lavadora en Holguín', mine)).toEqual([]);
    expect(namedIn('publica en este grupo que vendo una lavadora en Holguín', mine)).toEqual([]);
  });

  it('understands the answer to "which one?"', () => {
    const o = g('Pokémon Latinoamérica', 'Pokémon Cuba', 'Pokémon Cuba Oriente');
    expect(names(chosen('en el de latinoamerica por favor', o))).toEqual(['Pokémon Latinoamérica']);
    expect(names(chosen('el pokemon latinoamreica', o))).toEqual(['Pokémon Latinoamérica']);
    expect(names(chosen('todos', o))).toHaveLength(3);
    expect(names(chosen('el segundo', o))).toEqual(['Pokémon Cuba']);
    expect(names(chosen('el de oriente', o))).toEqual(['Pokémon Cuba Oriente']);
    expect(chosen('pokemon', o)).toBeNull();
    for (const t of ['¿qué tiempo hace en Cuba?', 'mañana salgo de viaje para Cuba', 'gracias']) expect(chosen(t, o), t).toBeNull();
    expect(names(chosen('publícalo en el de Cuba y en el de Latinoamérica', o))).toEqual(['Pokémon Latinoamérica', 'Pokémon Cuba']);
    expect(names(chosen('cuba oriente', o))).toEqual(['Pokémon Cuba Oriente']);
    expect(names(chosen('cuba', o))).toEqual(['Pokémon Cuba']);
    expect(chosen('y además mira si alguien pregunta por cunas en los grupos de ventas de Cuba y dime cuánto piden', o)).toBeNull();
  });
});
