import { render } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { Avatar } from './TableDecor';
import { OpponentSeat } from './OpponentSeat';

describe('picture on the table seat', () => {
  it('shows the picture the player chose, and the illustrated one when none or an unknown one', () => {
    expect(render(<Avatar name="Ravi" pic="a3" />).getByTestId('chosen-avatar').textContent).toBe('🦊');
    expect(render(<Avatar name="Ravi" />).container.querySelector('img')).not.toBeNull();
    expect(render(<Avatar name="Ravi" pic="zzz" />).container.querySelector('[data-testid="chosen-avatar"]')).toBeNull();
  });
  it('an opponent seat uses the chosen picture', () => {
    const { getByTestId } = render(<OpponentSeat name="Asha" active={false} pic="a9" pos={{ x: 50, y: 10 } as never} />);
    expect(getByTestId('chosen-avatar').getAttribute('data-pic')).toBe('a9');
  });
});
