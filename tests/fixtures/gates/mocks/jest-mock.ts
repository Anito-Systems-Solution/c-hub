// M0-13/AC5: one banned mock form per fixture.
declare const jest: { mock(path: string): void };

jest.mock("../x");
