/** True inside a large place window. Panels leave out their own title there: the window already shows it. */
import { createContext, useContext } from "react";
export const InPlace = createContext(false);
export const useInPlace = () => useContext(InPlace);
