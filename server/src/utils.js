export class HttpError extends Error {
  constructor(status, message) { super(message); this.status = status; }
}
export const ah = (fn) => (req, res, next) => Promise.resolve(fn(req, res, next)).catch(next);
// Unwrap a Supabase { data, error } result
export const must = ({ data, error }) => {
  if (error) throw new HttpError(500, error.message);
  return data;
};
export const num = (v) => (v === null || v === undefined || v === '' ? NaN : Number(v));
