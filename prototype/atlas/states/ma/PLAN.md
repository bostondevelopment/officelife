# Massachusetts rollout plan

Made 2026-12-26 by `rollout.py plan ma` from 2024 job figures. Do not edit: put judgment in `adjust.json` and run it again.

**351 towns or areas, 7,029,917 people, 3,648,389 jobs, in 24 sections. 27% of the state's jobs are inside a finished map area today.**

![The plan as a map](map.svg)

| Order | Section | Wave | Jobs | People | On the map | Map areas to add | Would reach | Target | Score | Known for |
|---|---|---|---|---|---|---|---|---|---|---|
| 1 | Boston area | 1 | 1,229,662 | 1,661,503 | 69% | 4 | 92% | 545 | 96.7 | finance and insurance, professional and technical services, information and media |
| 2 | Worcester area | 1 | 251,610 | 558,566 | 0% | 4 | 67% | 245 | 88.2 | a typical mix |
| 3 | Burlington and Woburn area | 1 | 187,675 | 249,178 | 0% | 4 | 95% | 210 | 87.4 | wholesale, information and media, professional and technical services, construction |
| 4 | Springfield area | 1 | 212,661 | 495,158 | 0% | 5 | 84% | 225 | 85.7 | transport and warehousing, health care |
| 5 | Brockton and Canton area | 1 | 179,894 | 417,792 | 0% | 5 | 78% | 210 | 83.2 | construction, wholesale, other services |
| 6 | Framingham and Marlborough area | 1 | 163,188 | 308,209 | 0% | 5 | 84% | 200 | 83.0 | company head offices, information and media, manufacturing |
| 7 | Lowell and Andover area | 1 | 173,138 | 361,956 | 0% | 6 | 92% | 205 | 81.5 | manufacturing |
| 8 | North Shore (Danvers, Salem and Lynn) | 1 | 158,929 | 376,560 | 0% | 5 | 91% | 195 | 81.1 | a typical mix |
| 9 | Waltham and Newton area | 2 | 235,212 | 388,454 | 52% | 1 | 90% | 240 | 76.5 | company head offices, professional and technical services, information and media |
| 10 | Merrimack Valley (Lawrence and Haverhill) | 2 | 109,806 | 318,956 | 0% | 3 | 87% | 165 | 74.7 | manufacturing, construction |
| 11 | Milford and Franklin area | 2 | 111,346 | 250,569 | 0% | 6 | 84% | 165 | 73.2 | arts and recreation, construction, manufacturing, retail |
| 12 | Taunton and Attleboro area | 2 | 91,770 | 227,208 | 0% | 5 | 85% | 150 | 68.0 | wholesale, manufacturing |
| 13 | Leominster and Fitchburg area | 2 | 86,337 | 252,058 | 0% | 4 | 65% | 145 | 65.5 | manufacturing, government |
| 14 | Fall River area | 2 | 66,689 | 170,523 | 0% | 4 | 90% | 125 | 65.1 | transport and warehousing, retail, manufacturing |
| 15 | New Bedford area | 2 | 67,277 | 178,987 | 0% | 4 | 94% | 125 | 65.0 | manufacturing |
| 16 | Cape Cod (Barnstable to Provincetown) | 3 | 60,389 | 157,303 | 0% | 6 | 87% | 120 | 63.3 * | arts and recreation, construction, hotels and restaurants, retail |
| 17 | Northampton and Amherst area | 3 | 68,251 | 143,824 | 0% | 5 | 91% | 130 | 62.9 | education |
| 18 | Plymouth and the South Shore | 3 | 56,273 | 158,382 | 0% | 4 | 78% | 115 | 61.9 | hotels and restaurants, retail, construction |
| 19 | The Berkshires (Pittsfield and North Adams) | 3 | 55,750 | 128,422 | 0% | 5 | 82% | 115 | 58.8 * | a typical mix |
| 20 | Greenfield area | 3 | 27,325 | 77,704 | 0% | 3 | 76% | 80 | 49.1 | manufacturing, government, education |
| 21 | Falmouth and Bourne area | 3 | 25,156 | 68,029 | 0% | 5 | 95% | 80 | 49.0 | arts and recreation, construction, government, retail |
| 22 | Gloucester area | 3 | 15,337 | 45,791 | 0% | 2 | 99% | 60 | 48.7 | manufacturing, hotels and restaurants |
| 23 | Martha's Vineyard | 3 | 8,020 | 20,530 | 0% | 1 | 67% | 45 | 32.4 | arts and recreation, construction, government, retail |
| 24 | Nantucket area | 3 | 6,694 | 14,255 | 0% | 1 | 91% | 40 | 29.1 | construction, arts and recreation, business support |

- **Wave 1:** 8 sections, 38 map areas. After it, 65% of the state's jobs are inside a map area.
- **Wave 2:** 7 sections, 27 map areas. After it, 79% of the state's jobs are inside a map area.
- **Wave 3:** 9 sections, 32 map areas. After it, 87% of the state's jobs are inside a map area.

"Would reach" is the share of the section's jobs inside a map area once its areas are built. The rest is spread too thinly for an area; those towns' main employers and landmarks are handled as single places. Target is the number of organizations for the whole section. A star marks a score changed by judgment.

Job figures leave out the self-employed and the military, and some employers report every worker at one address. Check any surprising number before relying on it.

## Changed by judgment

- **Cape Cod (Barnstable to Provincetown)** +3: Job figures are averaged over quiet months, so they understate a summer economy of hotels, theaters and harbors.
- **The Berkshires (Pittsfield and North Adams)** +3: Its museums, music and theater festivals matter far more to the map than their job counts suggest.

## Kinds of work our industries do not cover

Decide on these before the sections that depend on them: construction (9 sections), wholesale (3 sections), transport and warehousing (2 sections), company head offices (2 sections), other services (1 section), business support (1 section).

## Famous names still to add

1. **Boston area:** PC World, University of Massachusetts, National Fire Protection Association, Object Management Group, Archdiocese of Boston, American Meteorological Society, Xiph.Org Foundation, Harmonix Music Systems, The Fletcher School of Law and Diplomacy, United States Court of Appeals for the First Circuit, WB Games Boston, Ghost Story Games, Ceres, Federal Home Loan Banks, Mark of the Unicorn
2. **Worcester area:** Clark University, College of the Holy Cross, Diocese of Worcester, American Antiquarian Society, BJ's Wholesale Club, Saba University School of Medicine, Virtusa, David Clark Company, Worcester State University, Assumption University, IPG Photonics, One World Youth Project, Telegram & Gazette, American Optical, Norton Abrasives
3. **Burlington and Woburn area:** iRobot, Avid Technology, Analog Devices, OASIS, Nuance Communications, Monotype, RSA, Alliance for Open Media, Shirley Jackson Award, EnterpriseDB, MITRE Corporation, Skyworks Solutions, Teradyne, Charles River Laboratories, New England Association of Schools and Colleges
4. **Springfield area:** Naismith Memorial Basketball Hall of Fame, Merriam-Webster, Smith & Wesson, Webster's Dictionary, Diocese of Springfield in Massachusetts, Savage Arms, Volleyball Hall of Fame, Springfield Thunderbirds, Western Mass Pioneers, Springfield College, Peter Pan Bus Lines, Thompson Center Arms, Titanic Historical Society, Big Y World Class Market, Friendly's
5. **Brockton and Canton area:** Baskin-Robbins, Dunkin', Avedis Zildjian Company, Stone & Webster, Rockport Company, Judge Rotenberg Center, Clean Harbors, Fuller Craft Museum, LoJack, Stonehill College, W.B. Mason
6. **Framingham and Marlborough area:** Bose Corporation, Staples Inc., MathWorks, Boston Scientific, TJX Companies, Cognex Corporation, International Data Corporation, T.J. Maxx, The Princeton Review, Tilted Mill Entertainment, Marshalls, Hologic, Netezza, Sunovion, A K Peters, Ltd.
7. **Lowell and Andover area:** University of Massachusetts Lowell, Bruker, Millipore Corporation, Automatix, E Ink Corporation, Entegris, M/A-COM Technology Solutions, MKS Instruments, Market Basket, Shawsheen Indians, Wellfleet Communications, Aras Corp, Fishman, Konarka Technologies, NetScout Systems
8. **North Shore (Danvers, Salem and Lynn):** The Satanic Temple, Deathwish Inc., AbioMed, Affiliated Managers Group, Hasbro Interactive, Salem State University, Altova, Cell Signaling Technology, Axcelis Technologies, Brigham's Ice Cream, Peabody Museum of Salem
9. **Waltham and Newton area:** Polaroid Corporation, Saucony, WiTricity, PerkinElmer, The Conversation, Steinway Musical Instruments, Hairenik, InnoCentive, PAREXEL, AquaBounty Technologies, CyberArk, Massachusetts Medical Society, Adapteva, Foster-Miller, Mercer Family Foundation
10. **Merrimack Valley (Lawrence and Haverhill):** Dodge, Alfa Aesar, Malden Mills, Muzzy Lane
11. **Milford and Franklin area:** New England Patriots, New England Revolution, Waters Corporation, Robert F. Kennedy Jr. 2024 presidential campaign, New England Revolution II, The Kraft Group
12. **Taunton and Attleboro area:** Samsonite, Ocean Spray, DePuy
13. **Leominster and Fitchburg area:** Commonwealth Fusion Systems, Fitchburg State University, 25th Marine Regiment, American Superconductor
14. **Fall River area:** Diocese of Fall River, Fall River Rovers
15. **New Bedford area:** Titleist, Acushnet Company
16. **Cape Cod (Barnstable to Provincetown):** Cape Air, Cape Cod Potato Chips
17. **Northampton and Amherst area:** Smith College, Mount Holyoke College, Ecstatic Peace!, Sophia Smith Collection, Yiddish Book Center
18. **Plymouth and the South Shore:** The Mayflower Society, Factory Five Racing, PartyLite
19. **The Berkshires (Pittsfield and North Adams):** American Institute for Economic Research, Geekcorps, Black Rock FC, Williams College Museum of Art
20. **Greenfield area:** Yankee Candle Company, Northfield Mount Hermon School, The L. S. Starrett Company
21. **Falmouth and Bourne area:** Woods Hole Oceanographic Institution, Marine Biological Laboratory
22. **Gloucester area:** Gorton's of Gloucester, C. B. Fisk

## Map areas, in order

1. **Boston area:** Boston (76,655 jobs); Quincy (70,485 jobs); Malden (55,317 jobs); Westwood (46,956 jobs)
2. **Worcester area:** Worcester (107,897 jobs); Westborough (28,729 jobs); Auburn (19,537 jobs); West Boylston (12,971 jobs)
3. **Burlington and Woburn area:** Woburn (79,246 jobs); Burlington (40,983 jobs); Wilmington (24,107 jobs); Melrose (10,322 jobs)
4. **Springfield area:** Springfield (94,650 jobs); Holyoke (39,543 jobs); Ludlow (16,541 jobs); Westfield (16,204 jobs); East Longmeadow (12,506 jobs)
5. **Brockton and Canton area:** Brockton (47,995 jobs); Stoughton (39,834 jobs); Norwell (25,934 jobs); West Bridgewater (14,797 jobs); Canton (12,303 jobs)
6. **Framingham and Marlborough area:** Framingham (60,059 jobs); Marlborough (45,685 jobs); Hopkinton (11,586 jobs); Maynard (10,189 jobs); Hudson (9,652 jobs)
7. **Lowell and Andover area:** Lowell (68,588 jobs); Andover (30,189 jobs); Billerica (22,274 jobs); Westford (17,738 jobs); Tewksbury (10,155 jobs); Tyngsborough (10,976 jobs)
8. **North Shore (Danvers, Salem and Lynn):** Danvers (77,902 jobs); Lynn (33,005 jobs); Lynnfield (14,329 jobs); Beverly (10,898 jobs); Ipswich (8,341 jobs)
9. **Waltham and Newton area:** Concord (17,442 jobs)
10. **Merrimack Valley (Lawrence and Haverhill):** Lawrence (54,377 jobs); Haverhill (21,535 jobs); Newburyport (19,669 jobs)
11. **Milford and Franklin area:** Milford (29,590 jobs); Foxborough (19,805 jobs); Franklin (13,576 jobs); North Attleborough (12,916 jobs); Walpole (11,905 jobs); Mendon (6,330 jobs)
12. **Taunton and Attleboro area:** Taunton (29,927 jobs); Attleboro (17,234 jobs); Mansfield (14,811 jobs); Middleborough (9,282 jobs); Dighton (6,353 jobs)
13. **Leominster and Fitchburg area:** Leominster (25,743 jobs); Ayer (13,989 jobs); Gardner (8,459 jobs); Sterling (7,817 jobs)
14. **Fall River area:** Fall River (39,384 jobs); Freetown (8,586 jobs); Seekonk (7,690 jobs); Westport (4,334 jobs)
15. **New Bedford area:** New Bedford (42,905 jobs); Acushnet (8,621 jobs); Dartmouth (7,206 jobs); Mattapoisett (4,240 jobs)
16. **Cape Cod (Barnstable to Provincetown):** Barnstable (25,922 jobs); Dennis (6,990 jobs); Sandwich (5,218 jobs); Orleans (4,898 jobs); Barnstable (5,073 jobs); Chatham (4,417 jobs)
17. **Northampton and Amherst area:** Amherst (18,398 jobs); Northampton (20,674 jobs); Whately (13,103 jobs); South Hadley (6,115 jobs); Hatfield (3,676 jobs)
18. **Plymouth and the South Shore:** Plymouth (24,660 jobs); Wareham (7,880 jobs); Marshfield (5,887 jobs); Duxbury (5,455 jobs)
19. **The Berkshires (Pittsfield and North Adams):** Pittsfield (24,598 jobs); North Adams (8,055 jobs); Lee (5,666 jobs); Great Barrington (4,484 jobs); Lenox (2,915 jobs)
20. **Greenfield area:** Greenfield (12,434 jobs); Athol (4,456 jobs); Deerfield (3,783 jobs)
21. **Falmouth and Bourne area:** Falmouth (9,577 jobs); Mashpee (5,209 jobs); Bourne (4,659 jobs); Falmouth (2,740 jobs); Bourne (1,694 jobs)
22. **Gloucester area:** Gloucester (11,391 jobs); Manchester-by-the-Sea (3,732 jobs)
23. **Martha's Vineyard:** Oak Bluffs (5,378 jobs)
24. **Nantucket area:** Nantucket (6,071 jobs)

## Where each score comes from

| Section | jobs not on the map yet | jobs in its best map area | a busy center | people | famous names not on the map | close to what we have | Judgment |
|---|---|---|---|---|---|---|---|
| Boston area | 35.0 | 18.6 | 8.3 | 15.0 | 10.0 | 9.8 | 0 |
| Worcester area | 32.6 | 20.0 | 9.3 | 12.8 | 6.4 | 7.1 | 0 |
| Burlington and Woburn area | 30.9 | 18.7 | 8.4 | 11.2 | 8.8 | 9.4 | 0 |
| Springfield area | 31.6 | 19.4 | 10.0 | 12.6 | 9.0 | 3.1 | 0 |
| Brockton and Canton area | 30.7 | 16.6 | 6.9 | 12.2 | 8.6 | 8.2 | 0 |
| Framingham and Marlborough area | 30.1 | 17.5 | 7.0 | 11.6 | 8.0 | 8.8 | 0 |
| Lowell and Andover area | 30.4 | 18.1 | 6.8 | 11.9 | 5.4 | 8.9 | 0 |
| North Shore (Danvers, Salem and Lynn) | 29.9 | 18.6 | 6.8 | 12.0 | 5.3 | 8.5 | 0 |
| Waltham and Newton area | 27.9 | 12.4 | 6.0 | 12.1 | 8.3 | 9.8 | 0 |
| Merrimack Valley (Lawrence and Haverhill) | 27.8 | 17.1 | 5.7 | 11.7 | 4.5 | 7.9 | 0 |
| Milford and Franklin area | 27.9 | 14.6 | 5.2 | 11.2 | 6.1 | 8.2 | 0 |
| Taunton and Attleboro area | 26.7 | 14.6 | 5.0 | 11.0 | 3.4 | 7.3 | 0 |
| Leominster and Fitchburg area | 26.4 | 14.0 | 3.8 | 11.2 | 2.7 | 7.4 | 0 |
| Fall River area | 24.9 | 15.8 | 5.7 | 10.4 | 2.3 | 6.0 | 0 |
| New Bedford area | 24.9 | 16.1 | 5.7 | 10.5 | 2.5 | 5.3 | 0 |
| Cape Cod (Barnstable to Provincetown) | 24.3 | 14.0 | 5.7 | 10.2 | 2.3 | 3.8 | 3 |
| Northampton and Amherst area | 25.0 | 12.6 | 7.7 | 10.1 | 4.4 | 3.1 | 0 |
| Plymouth and the South Shore | 23.9 | 13.8 | 5.2 | 10.3 | 2.2 | 6.5 | 0 |
| The Berkshires (Pittsfield and North Adams) | 23.8 | 13.8 | 6.1 | 9.8 | 2.3 | 0.0 | 3 |
| Greenfield area | 19.7 | 11.1 | 3.6 | 8.8 | 2.4 | 3.5 | 0 |
| Falmouth and Bourne area | 19.3 | 10.1 | 3.7 | 8.6 | 2.9 | 4.4 | 0 |
| Gloucester area | 16.5 | 10.7 | 4.5 | 7.8 | 1.9 | 7.3 | 0 |
| Martha's Vineyard | 13.0 | 7.9 | 2.1 | 6.2 | 0.0 | 3.2 | 0 |
| Nantucket area | 12.0 | 8.3 | 2.3 | 5.5 | 0.0 | 1.0 | 0 |

## Towns in each section

**1. Boston area** (24): Boston (mapped), Cambridge (mapped), Quincy, Somerville (mapped), Braintree, Needham, Medford, Norwood, Brookline (mapped), Weymouth, Hingham, Dedham, Chelsea (mapped), Westwood, Malden, Everett (50% mapped), Revere, Saugus, Milton, Scituate, Cohasset, Winthrop, Hull, Nahant

**2. Worcester area** (34): Worcester, Westborough, Shrewsbury, Northborough, Auburn, Webster, Oxford, Southbridge, Northbridge, Sturbridge, Millbury, Grafton, Charlton, West Boylston, Holden, Sutton, Dudley, Leicester, Spencer, Boylston, Rutland, Barre, Douglas, Upton, Paxton, West Brookfield, North Brookfield, Berlin, East Brookfield, Hardwick, Brookfield, New Braintree, Petersham, Oakham

**3. Burlington and Woburn area** (10): Burlington, Woburn, Wilmington, Bedford, Wakefield, North Reading, Winchester, Reading, Stoneham, Melrose

**4. Springfield area** (25): Springfield, Holyoke, Chicopee, Westfield, West Springfield, Agawam, East Longmeadow, Ludlow, Wilbraham, Palmer, Longmeadow, Belchertown, Ware, Southwick, Monson, Hampden, Warren, Brimfield, Russell, Sandisfield, Wales, Granville, Blandford, Holland, Tolland

**5. Brockton and Canton area** (19): Brockton, Canton, Stoughton, Easton, Norwell, Randolph, Bridgewater, Rockland, Hanover, West Bridgewater, Pembroke, Sharon, Avon, Abington, Whitman, Holbrook, East Bridgewater, Hanson, Halifax

**6. Framingham and Marlborough area** (15): Framingham, Marlborough, Natick, Hopkinton, Hudson, Southborough, Sudbury, Holliston, Ashland, Maynard, Wayland, Medfield, Stow, Dover, Sherborn

**7. Lowell and Andover area** (12): Lowell, Andover, Billerica, Chelmsford, Tewksbury, Westford, Dracut, Littleton, Tyngsborough, Pepperell, Carlisle, Dunstable

**8. North Shore (Danvers, Salem and Lynn)** (15): Danvers, Beverly, Peabody, Lynn, Salem, Lynnfield, Ipswich, Middleton, Marblehead, Swampscott, Rowley, Topsfield, Wenham, Hamilton, Boxford

**9. Waltham and Newton area** (11): Waltham (mapped), Newton (27% mapped), Lexington (29% mapped), Wellesley, Watertown (mapped), Concord, Acton, Arlington (61% mapped), Belmont (mapped), Weston (34% mapped), Lincoln

**10. Merrimack Valley (Lawrence and Haverhill)** (12): Lawrence, Haverhill, Methuen, North Andover, Newburyport, Amesbury, Salisbury, Georgetown, Newbury, Groveland, Merrimac, West Newbury

**11. Milford and Franklin area** (16): Milford, Franklin, Foxborough, North Attleborough, Walpole, Wrentham, Bellingham, Plainville, Medway, Uxbridge, Norfolk, Hopedale, Millis, Mendon, Blackstone, Millville

**12. Taunton and Attleboro area** (10): Taunton, Attleboro, Mansfield, Raynham, Middleborough, Norton, Lakeville, Rehoboth, Dighton, Berkley

**13. Leominster and Fitchburg area** (23): Leominster, Fitchburg, Gardner, Ayer, Harvard, Clinton, Boxborough, Groton, Shirley, Sterling, Lunenburg, Lancaster, Westminster, Townsend, Winchendon, Bolton, Templeton, Princeton, Ashburnham, Ashby, Hubbardston, Phillipston, Royalston

**14. Fall River area** (6): Fall River, Seekonk, Swansea, Somerset, Westport, Freetown

**15. New Bedford area** (8): New Bedford, Dartmouth, Fairhaven, Mattapoisett, Marion, Acushnet, Rochester, Gosnold

**16. Cape Cod (Barnstable to Provincetown)** (11): Barnstable, Yarmouth, Sandwich, Dennis, Harwich, Chatham, Orleans, Brewster, Eastham, Wellfleet, Truro

**17. Northampton and Amherst area** (21): Northampton, Amherst, Easthampton, South Hadley, Hadley, Hatfield, Whately, Southampton, Granby, Sunderland, Williamsburg, Huntington, Westhampton, Plainfield, Chesterfield, Pelham, Goshen, Worthington, Chester, Cummington, Montgomery

**18. Plymouth and the South Shore** (8): Plymouth, Wareham, Marshfield, Kingston, Duxbury, Carver, Provincetown, Plympton

**19. The Berkshires (Pittsfield and North Adams)** (32): Pittsfield, North Adams, Great Barrington, Williamstown, Lenox, Lee, Dalton, Adams, Sheffield, Stockbridge, Lanesborough, Cheshire, Egremont, Hancock, New Marlborough, West Stockbridge, Otis, Becket, Hinsdale, Clarksburg, Peru, Monterey, Richmond, Alford, Washington, Windsor, Florida, Tyringham, Savoy, Middlefield, Mount Washington, New Ashford

**20. Greenfield area** (25): Greenfield, Deerfield, Athol, Montague, Orange, Gill, Shelburne, Erving, Bernardston, Charlemont, Northfield, Buckland, Conway, Colrain, Ashfield, Leyden, Shutesbury, Leverett, New Salem, Rowe, Wendell, Hawley, Heath, Monroe, Warwick

**21. Falmouth and Bourne area** (3): Falmouth, Bourne, Mashpee

**22. Gloucester area** (4): Gloucester, Manchester-by-the-Sea, Essex, Rockport

**23. Martha's Vineyard** (6): Oak Bluffs, Edgartown, Tisbury, West Tisbury, Chilmark, Aquinnah

**24. Nantucket area** (1): Nantucket

