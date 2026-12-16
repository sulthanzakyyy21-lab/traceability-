const PLANT1_DRYER_CHECKLIST = [
  { no: 1, item: 'Line Sirkulasi Final Tank C01 s/d C03', swab: null, floor: 'Lt. 1' },
  { no: 2, item: 'Line Final Tank C01 s/d C03 to Feed Tank', swab: null, floor: 'Lt. 1' },
  { no: 3, item: 'Feed Tank Dryer', swab: '1', floor: 'Lt. 1' },
  { no: 4, item: 'Feed System (nozzle + recycle)', swab: null, floor: 'Lt. 5' },
  { no: 5, item: 'Feed Line (nozzle only)', swab: null, floor: 'Lt. 5' },
  { no: 6, item: 'Dryer Chamber dan VF', swab: null, floor: 'Lt. 2' },
  { no: 7, item: 'COP Bag Filter', swab: null, floor: 'Lt. 5' }
];

const PLANT2_DRYER_CHECKLIST = [
  { no: 1, item: 'Line Sirkulasi Final Tank C100 s/d C300', swab: null, floor: 'Lt. 1' },
  { no: 2, item: 'Line Final Tank C100 s/d C300 to Feed Tank', swab: null, floor: 'Lt. 1' },
  { no: 3, item: 'Feed Tank Dryer', swab: '1', floor: 'Lt. 1' },
  { no: 4, item: 'Feed System (nozzle + recycle)', swab: null, floor: 'Lt. 8' },
  { no: 5, item: 'Feed Line (nozzle only)', swab: null, floor: 'Lt. 8' },
  { no: 6, item: 'Dryer Chamber dan VF', swab: null, floor: 'Lt. 3' },
  { no: 7, item: 'COP Bag Filter', swab: null, floor: 'Lt. 8' }
];

const PLANT1_PACKING_CHECKLIST = [
  { no: 1, item: 'COP Sieveter', swab: '1', floor: 'Lt. 2' },
  { no: 2, item: 'COP Hopper Atas lt. 2', swab: '1', floor: 'Lt. 2' },
  { no: 3, item: 'COP Screw Besar dan Kecil', swab: '1', floor: 'Lt. 1' },
  { no: 4, item: 'COP Weighing Hopper', swab: '1', floor: 'Lt. 2' }
];

const PLANT2_PACKING_CHECKLIST = [
  { no: 1, item: 'COP Sieveter', swab: '1', floor: 'Lt. 3' },
  { no: 2, item: 'COP IC Silo', swab: '1', floor: 'Lt. 2' },
  { no: 3, item: 'COP Hopper dan Screw Auger', swab: '1', floor: 'Lt. 1', aliases: ['cop hopper screw auger dan line by pass'] },
  { no: 4, item: 'COP Head Filling Produk', swab: '1', floor: 'Lt. 1' }
];

module.exports = {
  PLANT1_DRYER_CHECKLIST,
  PLANT2_DRYER_CHECKLIST,
  PLANT1_PACKING_CHECKLIST,
  PLANT2_PACKING_CHECKLIST
};

