import { createContext, useContext, useState, type ReactNode } from 'react';
import { today, type Ymd } from '../domain/dates';

const DateCtx = createContext<{ date: Ymd; setDate: (d: Ymd) => void; goToday: () => void }>({
  date: today(),
  setDate: () => {},
  goToday: () => {},
});

export function DateProvider({ children }: { children: ReactNode }) {
  const [date, setDate] = useState<Ymd>(today());
  return (
    <DateCtx.Provider
      value={{
        date,
        setDate,
        goToday: () => setDate(today()),
      }}
    >
      {children}
    </DateCtx.Provider>
  );
}

export function useDate() {
  return useContext(DateCtx);
}
