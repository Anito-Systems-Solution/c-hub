// M0-13/AC5: one banned mock form per fixture.
import { vi } from "vitest";

declare const a: { b(): number };

vi.spyOn(a, "b").mockImplementation(() => 1);
