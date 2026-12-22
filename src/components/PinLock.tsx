import { useEffect, useState } from 'react';
import { hashPin } from '../lib/storage';

export function PinLockScreen({
  expectedHash,
  onUnlock,
}: {
  expectedHash: string;
  onUnlock: () => void;
}) {
  const [pin, setPin] = useState('');
  const [error, setError] = useState('');

  const verify = async (candidate: string) => {
    const h = await hashPin(candidate);
    if (h === expectedHash) {
      setError('');
      setPin('');
      onUnlock();
    } else {
      setError('Incorrect PIN. Please try again.');
      setPin('');
    }
  };

  useEffect(() => {
    if (pin.length === 4) {
      void verify(pin);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pin]);

  const pressDigit = (d: string) => {
    if (pin.length >= 4) return;
    setError('');
    setPin((prev) => prev + d);
  };

  return (
    <div className="fixed inset-0 z-[100] bg-[#121212] text-white flex items-center justify-center p-4">
      <div className="w-full max-w-xs rounded-2xl border border-neutral-800 bg-[#18181b] p-6 text-center space-y-5">
        <div className="flex flex-col items-center gap-2">
          <span className="inline-flex items-center justify-center w-10 h-8 rounded bg-[#ffc61a] text-[#121212] font-mono font-bold text-sm">
            AL
          </span>
          <h1 className="text-lg font-bold tracking-tight">AutoLedger India</h1>
          <p className="text-xs text-neutral-400">Enter your 4-digit PIN to unlock</p>
        </div>

        <div className="flex justify-center gap-3 py-1" aria-label="PIN progress">
          {[0, 1, 2, 3].map((i) => (
            <span
              key={i}
              className={`w-3.5 h-3.5 rounded-full border ${
                i < pin.length
                  ? 'bg-[#ffc61a] border-[#ffc61a]'
                  : 'border-neutral-600 bg-transparent'
              }`}
            />
          ))}
        </div>

        {error && <p className="text-xs text-[#ff8a7a] font-medium">{error}</p>}

        <div className="grid grid-cols-3 gap-2.5">
          {['1', '2', '3', '4', '5', '6', '7', '8', '9'].map((d) => (
            <button
              key={d}
              type="button"
              onClick={() => pressDigit(d)}
              className="min-h-[52px] rounded-xl bg-neutral-900 border border-neutral-800 hover:bg-neutral-800 text-lg font-mono font-semibold cursor-pointer transition-colors"
            >
              {d}
            </button>
          ))}
          <button
            type="button"
            onClick={() => {
              setPin('');
              setError('');
            }}
            className="min-h-[52px] rounded-xl text-xs font-semibold text-neutral-400 hover:text-white cursor-pointer"
          >
            Clear
          </button>
          <button
            type="button"
            onClick={() => pressDigit('0')}
            className="min-h-[52px] rounded-xl bg-neutral-900 border border-neutral-800 hover:bg-neutral-800 text-lg font-mono font-semibold cursor-pointer transition-colors"
          >
            0
          </button>
          <button
            type="button"
            onClick={() => setPin((prev) => prev.slice(0, -1))}
            className="min-h-[52px] rounded-xl text-xs font-semibold text-neutral-400 hover:text-white cursor-pointer"
          >
            Back
          </button>
        </div>

        <input
          type="password"
          inputMode="numeric"
          maxLength={4}
          autoFocus
          value={pin}
          aria-label="Type 4-digit PIN"
          onChange={(e) => {
            const digits = e.target.value.replace(/\D/g, '').slice(0, 4);
            setError('');
            setPin(digits);
          }}
          className="sr-only"
        />
      </div>
    </div>
  );
}
