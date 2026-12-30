import { fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import { VolumeBoost } from './VolumeBoost';

afterEach(() => localStorage.clear());

describe('VolumeBoost', () => {
  it('cycles the patient’s volume ×1 → ×2 → ×3 → ×1', () => {
    render(<VolumeBoost first="Ray" />);
    const b = screen.getByRole('button', { name: /Ray’s volume: ×1/ });
    fireEvent.click(b);
    expect(screen.getByRole('button', { name: /×2/ })).toHaveTextContent('Volume ×2');
    fireEvent.click(screen.getByRole('button'));
    fireEvent.click(screen.getByRole('button'));
    expect(screen.getByRole('button')).toHaveTextContent('Volume ×1');
  });
});
