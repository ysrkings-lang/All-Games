// 50 realistic first names for computer seats (no wallet: a computer neither pays nor wins coins, see migration 0038). Seats remain flagged `bot` and the UI keeps a small marker.
export const SEAT_NAMES = ["Ravi","Priya","Arjun","Sneha","Kiran","Anjali","Suresh","Divya","Rahul","Lakshmi","Vikram","Meena","Naveen","Pooja","Srinivas","Kavya","Manoj","Swathi","Teja","Harini","Venkat","Bhavana","Ajay","Sravani",
  "Mohan","Deepak","Nikhil","Rohit","Sandeep","Girish","Prasad","Mahesh","Ramesh","Satish","Anil","Varun","Karthik","Harsha","Charan","Ganesh","Tarun","Pavan","Sowmya","Deepika","Madhavi","Jyothi","Padma","Rekha","Sirisha","Yamini"];
export function seatNames(count: number, taken: string[] = [], rnd: () => number = Math.random): string[] {
  const pool = SEAT_NAMES.filter(n => !taken.includes(n));
  const out: string[] = [];
  while (out.length < count && pool.length) out.push(pool.splice(Math.floor(rnd() * pool.length), 1)[0]!);
  return out;
}
