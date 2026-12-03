import { render } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { Seat } from './TableParts';

describe('level badge on my avatar', () => {
  it('is a solid gold circle with the level number, above the picture; absent when the level is unknown', () => {
    const b = render(<Seat name="Me" active={false} level={19} />).getByTestId('level-badge');
    expect(b.textContent).toBe('19'); expect(b.className).toMatch(/bg-gold/); expect(b.className).toMatch(/z-20/);
    expect(render(<Seat name="Me" active={false} />).container.querySelector('[data-testid="level-badge"]')).toBeNull();
  });
});
