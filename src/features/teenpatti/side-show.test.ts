import { describe, expect, it } from 'vitest';
import { canAnswerSideShow } from './side-show';

const human = (id: string, status = 'playing') => ({ status, user_id: id });
describe('Side Show answers', () => {
  it('the challenged player may answer', () => expect(canAnswerSideShow(human('u1'), { is_bot: false, user_id: 'u1' })).toBe(true));
  it('another player at the table may not answer for a person', () => expect(canAnswerSideShow(human('u2'), { is_bot: false, user_id: 'u1' })).toBe(false));
  it('a computer target can be answered by a seated, playing player', () => expect(canAnswerSideShow(human('u2'), { is_bot: true, user_id: null })).toBe(true));
  it('nobody who is not seated may answer, not even for a computer', () => {
    expect(canAnswerSideShow(undefined, { is_bot: true, user_id: null })).toBe(false);
    expect(canAnswerSideShow(null, { is_bot: false, user_id: 'u1' })).toBe(false);
  });
  it('a seat that has packed or left may not answer', () => {
    expect(canAnswerSideShow(human('u2', 'packed'), { is_bot: true, user_id: null })).toBe(false);
    expect(canAnswerSideShow(human('u1', 'disconnected'), { is_bot: false, user_id: 'u1' })).toBe(false);
  });
});
