import { describe, expect, it } from 'vitest';
import { guessBrand, guessSeason, guessTeam, suggestAttributes } from '../tagging';

describe('title suggestions', () => {
  it('finds clubs, longest alias first', () => {
    expect(guessTeam('Newcastle United Home Jersey 2026/27 | Player Version')).toBe('Newcastle United');
    expect(guessTeam('26/27 Real madrid special training suit')).toBe('Real Madrid');
    expect(guessTeam('FC Barcelona Nike Windbreaker Jacket – Kobe(Version 2)')).toBe('Barcelona');
    expect(guessTeam('Inter Miami Home 2026')).toBe('Inter Miami');
    expect(guessTeam('Psg Special Kit ')).toBe('PSG');
    expect(guessTeam('Cristiano Ronaldo 2004 Portugal Retro Shirt')).toBe('Portugal');
    expect(guessTeam('ZIP UP HOODIE BLACK')).toBeNull();
    expect(guessTeam('Bayern Munich Double Faced')).toBe('Bayern Munich');
  });

  it('prefers clubs the admin already created', () => {
    expect(guessTeam('Real Madrid Blackout Tracksuit', ['Real Madrid CF', 'Real Madrid'])).toBe('Real Madrid');
    expect(guessTeam('Nejmeh SC Home Kit', ['Nejmeh SC'])).toBe('Nejmeh SC');
  });

  it('parses seasons, not retro years', () => {
    expect(guessSeason('Arsenal 26/27 Tracksuit')).toBe('2026-2027');
    expect(guessSeason('Newcastle United Home Jersey 2026/27')).toBe('2026-2027');
    expect(guessSeason('Ronaldo 2006/07 Real Madrid Retro Shirt')).toBe('2006-2007');
    expect(guessSeason('Cannavaro 2006 Italy World Cup Retro Shirt')).toBeNull();
    expect(guessSeason('Black/White 12/34')).toBeNull();
  });

  it('brands and tags', () => {
    expect(guessBrand(' Nike Phantom 6 Low Elite TF')).toBe('Nike');
    expect(guessBrand('Predator Elite Laceless AG ')).toBe('Adidas');
    expect(guessBrand('Copa America Retro Shirt')).toBeNull();
    expect(suggestAttributes({ title: 'Real Madrid Home Socks 26/27', tags: [] })).toEqual({ club: 'Real Madrid', season: '2026-2027', addTags: ['socks'] });
    expect(suggestAttributes({ title: 'Real Madrid Home Socks 26/27', club_id: 'x', season: '2025-2026', tags: ['Socks'] })).toEqual({});
  });
});
