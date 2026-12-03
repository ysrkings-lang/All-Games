import {describe,it,expect} from 'vitest';
import {ENTRY_TIERS,prizeQuote,prizeShares} from './policy';
describe('independent virtual chip terms',()=>{
 it('supports exactly the requested ten tiers',()=>expect(ENTRY_TIERS).toEqual([5,10,20,50,100,200,500,1000,1500,2000]));
 it('allocates 10% of 100 internally',()=>expect(prizeQuote([50,50]).allocation).toBe(10));
 it('awards the remaining 90% of 100',()=>expect(prizeQuote([50,50]).prize).toBe(90));
 it('rounds allocation down without losing whole chips',()=>expect(prizeQuote([5])).toEqual({pool:5,allocation:0,prize:5}));
 it('does not fund a computer contribution',()=>expect(prizeQuote([20,0,0,0])).toEqual({pool:20,allocation:2,prize:18}));
 it('splits tied winners in stable order',()=>expect(prizeShares(27,2)).toEqual([14,13]));
 it('retains the same prize amount for a computer winner',()=>expect(prizeShares(prizeQuote([100,100]).prize,1)).toEqual([180]));
 it('rejects negative contributions',()=>expect(()=>prizeQuote([-1])).toThrow());
 it('rejects fractions',()=>expect(()=>prizeQuote([1.5])).toThrow());
});
