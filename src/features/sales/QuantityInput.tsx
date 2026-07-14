import { useEffect, useRef, useState } from "react";
import {
  parseQuantityToMilli,
  quantityMilliToInput,
} from "../../lib/formatters";

interface QuantityInputProps {
  label: string;
  onCommit: (quantityMilli: number) => void;
  onInvalid: (message: string) => void;
  quantityMilli: number;
}

export function QuantityInput({
  label,
  onCommit,
  onInvalid,
  quantityMilli,
}: QuantityInputProps) {
  const [value, setValue] = useState(() => quantityMilliToInput(quantityMilli));
  const focusedRef = useRef(false);

  useEffect(() => {
    if (!focusedRef.current) {
      setValue(quantityMilliToInput(quantityMilli));
    }
  }, [quantityMilli]);

  function commit() {
    focusedRef.current = false;
    try {
      const nextQuantity = parseQuantityToMilli(value);
      if (nextQuantity <= 0) {
        throw new Error("Miktar sıfırdan büyük olmalı.");
      }
      onCommit(nextQuantity);
      setValue(quantityMilliToInput(nextQuantity));
    } catch (error) {
      setValue(quantityMilliToInput(quantityMilli));
      onInvalid(
        error instanceof Error ? error.message : "Geçerli bir miktar girin.",
      );
    }
  }

  return (
    <input
      aria-label={`${label} miktarı`}
      className="quantity-control__input"
      inputMode="decimal"
      onBlur={commit}
      onChange={(event) => setValue(event.target.value)}
      onFocus={(event) => {
        focusedRef.current = true;
        event.currentTarget.select();
      }}
      onKeyDown={(event) => {
        if (event.key === "Enter") {
          event.preventDefault();
          event.currentTarget.blur();
        } else if (event.key === "Escape") {
          setValue(quantityMilliToInput(quantityMilli));
          event.currentTarget.blur();
        }
      }}
      value={value}
    />
  );
}
