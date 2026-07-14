interface Ean13BarcodeProps {
  value: string;
}

const leftOdd = [
  "0001101",
  "0011001",
  "0010011",
  "0111101",
  "0100011",
  "0110001",
  "0101111",
  "0111011",
  "0110111",
  "0001011",
];

const leftEven = [
  "0100111",
  "0110011",
  "0011011",
  "0100001",
  "0011101",
  "0111001",
  "0000101",
  "0010001",
  "0001001",
  "0010111",
];

const right = [
  "1110010",
  "1100110",
  "1101100",
  "1000010",
  "1011100",
  "1001110",
  "1010000",
  "1000100",
  "1001000",
  "1110100",
];

const parity = [
  "OOOOOO",
  "OOEOEE",
  "OOEEOE",
  "OOEEEO",
  "OEOOEE",
  "OEEOOE",
  "OEEEOO",
  "OEOEOE",
  "OEOEEO",
  "OEEOEO",
];

export function normalizeEan13(value: string): string | null {
  if (!/^\d{12,13}$/.test(value)) {
    return null;
  }
  const payload = value.slice(0, 12);
  const weightedSum = payload
    .split("")
    .reduce(
      (sum, digit, index) =>
        sum + Number(digit) * (index % 2 === 0 ? 1 : 3),
      0,
    );
  const checkDigit = String((10 - (weightedSum % 10)) % 10);
  if (value.length === 13 && value[12] !== checkDigit) {
    return null;
  }
  return `${payload}${checkDigit}`;
}

function encodeEan13(value: string): string {
  const firstDigit = Number(value[0]);
  const leftDigits = value.slice(1, 7).split("");
  const rightDigits = value.slice(7).split("");
  const leftBits = leftDigits
    .map((digit, index) =>
      parity[firstDigit][index] === "O"
        ? leftOdd[Number(digit)]
        : leftEven[Number(digit)],
    )
    .join("");
  const rightBits = rightDigits.map((digit) => right[Number(digit)]).join("");
  return `101${leftBits}01010${rightBits}101`;
}

export function Ean13Barcode({ value }: Ean13BarcodeProps) {
  const normalized = normalizeEan13(value);
  if (!normalized) {
    return <span className="barcode-error">Geçerli EAN-13 değil</span>;
  }
  const bits = encodeEan13(normalized);
  const guardIndexes = new Set([0, 2, 46, 48, 92, 94]);

  return (
    <svg
      aria-label={`EAN-13 barkod ${normalized}`}
      className="ean13"
      role="img"
      viewBox="0 0 95 62"
    >
      <rect fill="#fff" height="62" width="95" />
      {bits.split("").map((bit, index) =>
        bit === "1" ? (
          <rect
            fill="#000"
            height={guardIndexes.has(index) ? 48 : 44}
            key={index}
            width="1"
            x={index}
            y="1"
          />
        ) : null,
      )}
      <text
        fill="#000"
        fontFamily="Arial, sans-serif"
        fontSize="8"
        textAnchor="middle"
        x="47.5"
        y="59"
      >
        {normalized}
      </text>
    </svg>
  );
}
