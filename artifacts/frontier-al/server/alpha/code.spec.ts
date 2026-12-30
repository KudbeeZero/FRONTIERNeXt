import { expect, it } from "vitest";
import { newCode } from "./service";

it("codes never contain characters that are mistaken for one another", () => {
  const codes = Array.from({ length: 300 }, newCode);
  for (const code of codes) expect(code).toMatch(/^[A-Z0-9]{5}(-[A-Z0-9]{5}){3}$/);
  expect(codes.join("")).not.toMatch(/[0O1IL2Z5S8B]/);
  expect(new Set(codes).size).toBe(300);
});
