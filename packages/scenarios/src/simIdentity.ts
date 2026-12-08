import { z } from "zod";

/** Every customer is fictional. Phones use a 000 block and NRICs use unissued place-of-birth codes (18, 19, 20). Shared by the scenario files and the Live generator. */
export const SimPhone = z.string().regex(/-000 /, "simulated phone numbers use a 000 block");
export const SimNric = z.string().regex(/^\d{6}-(18|19|20)-\d{4}$/, "simulated NRICs use unissued place-of-birth codes 18, 19 or 20");
