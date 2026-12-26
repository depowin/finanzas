// Gastos que suelen ser de un viaje: lo que se reserva antes y lo que se paga fuera de Alemania. Es una lista general; no decide nada, solo sirve para proponer.
import { plain } from './values.js';

const BOOKED = /booking\.?\s?com|airbnb|\bvrbo\b|fewo.?direkt|hostelworld|expedia|agoda|trivago|hotels\.com|\bhotels?\b|\bhostels?\b|ferienwohnung|ferienhaus|jugendherberge|campingplatz|\bcamping\b|center ?parcs|reiseburo|\btui\b|check24.*reise|ryanair|lufthansa|eurowings|\bcondor\b|easyjet|wizz ?air|\biberia\b|vueling|transavia|air france|\bklm\b|swiss air|austrian airlines|\btap air|turkish airlines|\bvolotea\b|opodo|edreams|skyscanner|\b(vuelos?|alojamiento|albergue|apartamento turistico|vacaciones)\b|sncf|thalys|eurostar|trainline|renfe|trenitalia|direct ?ferries|\bferry\b|\bsixt\b|europcar|\bhertz\b|\bavis\b|rentalcars|vignette|vinetas?\b/;
/** Cadenas y autopistas de otros países de Europa, por si el banco no dice dónde se pagó. */
const FOREIGN = /carrefour|leclerc|intermarche|\b(super|hyper) u\b|auchan|monoprix|franprix|mercadona|eroski|\bmigros\b|\bbilla\b|albert heijn|delhaize|colruyt|esselunga|\bconad\b|pingo doce|autoroute|\bpeage\b|\bsanef\b|\baprr\b|\bvinci\b|autopista|autostrad|asfinag|auslandseinsatz|fremdwahrung|\b(sarl|sas|snc|s\.?r\.?l|s\.?p\.?a)\b/;
const COUNTRY = /\/(FR|ES|IT|AT|CH|NL|BE|LU|PT|GB|PL|CZ|DK|SE|NO|GR|HR|SI|HU|IE|TR|US)\b|\b(FRA|ESP|ITA|AUT|CHE|NLD|BEL|LUX|PRT|GBR|POL|CZE|DNK|SWE|NOR|GRC|HRV|SVN|HUN|IRL|TUR|USA)\b/, MONEY = /\b(CHF|GBP|USD|PLN|CZK|DKK|SEK|NOK|HUF|TRY)\b ?\d|\d ?(CHF|GBP|USD|PLN|CZK|DKK|SEK|NOK|HUF|TRY)\b/;
const all = t => [t.merchant, t.description, t.notes].filter(Boolean).join(' ');

export const soundsLikeTravel = t => BOOKED.test(plain(all(t)));
export const soundsAbroad = t => COUNTRY.test(all(t)) || MONEY.test(all(t)) || FOREIGN.test(plain(all(t)));
