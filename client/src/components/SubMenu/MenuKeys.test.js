import React from "react";
import { render } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import Men from "./Men";
import Women from "./Women";
import Slider from "../Slider/Slider";
import { menSlider, sliders } from "../Slider/SliderData";

jest.mock("swiper/react", () => ({
  Swiper: ({ children }) => <div>{children}</div>,
  SwiperSlide: ({ children }) => <div>{children}</div>,
}));
jest.mock("swiper", () => ({ Autoplay: {}, Pagination: {}, Navigation: {} }));
jest.mock("swiper/css", () => ({}), { virtual: true });
jest.mock("swiper/css/pagination", () => ({}), { virtual: true });
jest.mock("swiper/css/navigation", () => ({}), { virtual: true });

test("menus and sliders render without React key warnings", () => {
  const errors = jest.spyOn(console, "error").mockImplementation(() => {});
  try {
    render(
      <MemoryRouter>
        <Men />
        <Women />
        <Slider sliders={menSlider} />
        <Slider sliders={sliders} />
      </MemoryRouter>
    );
    const keyWarnings = errors.mock.calls.filter(([message]) =>
      typeof message === "string" && /unique "key" prop|same key/.test(message));
    expect(keyWarnings).toEqual([]);
  } finally {
    errors.mockRestore();
  }
});
