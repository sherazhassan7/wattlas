# Grid carbon intensity by hour, FY2025

Fossil-mix EF by month from 4 clean FCA months (2024-08, 2025-04, 2025-05, 2025-06); the other 8 months take the mean of those (0.618 tCO2/MWh of fossil generation). Tier EFs (capacity-weighted): coal_imported 0.865, coal_local 0.926, diesel 0.649, gas_domestic 0.475, mixed_oil_gas 0.664, rfo 0.719, rlng 0.361

| hour | intensity, monthly mix | constant mix |
|---|---|---|
| 00:00 | 0.2936 | 0.2933 |
| 01:00 | 0.2944 | 0.2942 |
| 02:00 | 0.2964 | 0.2961 |
| 03:00 | 0.2941 | 0.2938 |
| 04:00 | 0.2934 | 0.2932 |
| 05:00 | 0.2939 | 0.2937 |
| 06:00 | 0.2938 | 0.2936 |
| 07:00 | 0.2882 | 0.2880 |
| 08:00 | 0.2839 | 0.2837 |
| 09:00 | 0.2838 | 0.2836 |
| 10:00 | 0.2795 | 0.2793 |
| 11:00 | 0.2768 | 0.2766 |
| 12:00 | 0.2744 | 0.2742 |
| 13:00 | 0.2742 | 0.2740 |
| 14:00 | 0.2759 | 0.2757 |
| 15:00 | 0.2759 | 0.2757 |
| 16:00 | 0.2764 | 0.2762 |
| 17:00 | 0.2758 | 0.2756 |
| 18:00 | 0.2742 | 0.2740 |
| 19:00 | 0.2813 | 0.2812 |
| 20:00 | 0.2861 | 0.2859 |
| 21:00 | 0.2910 | 0.2908 |
| 22:00 | 0.2917 | 0.2915 |
| 23:00 | 0.2920 | 0.2918 |

## Is 23:00 the dirtiest hour?

- **int_monthly_mix**: dirtiest hour 2:00 (0.2964 tCO2/MWh); 23:00 ranks 8 of 24 at 0.292; cleanest 13:00 (0.2742).
- **int_constant_mix**: dirtiest hour 2:00 (0.2961 tCO2/MWh); 23:00 ranks 8 of 24 at 0.2918; cleanest 13:00 (0.274).

Limitation: the NPCC fossil block is one number per hour, so fuel switching WITHIN an evening (RFO and diesel peakers coming on) cannot raise the 23:00 figure here. The hourly shape is driven by the measured technology mix; if peakers matter, the true 23:00 intensity is higher than this method can see. DERIVED, with that caveat.
