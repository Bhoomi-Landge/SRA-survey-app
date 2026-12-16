// Sample cluster master data. Replace with an API call when a backend is available.
// lat/lng are APPROXIMATE area centres, used only to place the cluster on the map.
const suburban = {
  corp: 'Municipal Corporation of Greater Mumbai Suburban',
  district: 'Mumbai Suburban',
};
const city = {
  corp: 'Municipal Corporation of Greater Mumbai',
  district: 'Mumbai City',
};

export const CLUSTERS = [
  { id: 'KE_174', slum: 'Meghwadi', village: 'Majas', ward: 'K/E', taluka: 'Andheri', ...suburban, ownership: ['state'], lat: 19.1368, lng: 72.8585 },
  { id: 'KE_175', slum: 'Meghwadi', village: 'Majas', ward: 'K/E', taluka: 'Andheri', ...suburban, ownership: ['state'], lat: 19.1352, lng: 72.8612 },
  { id: 'FN_071', slum: 'Salt Pan', village: 'Salt Pan', ward: 'F/N', taluka: 'Mumbai City', ...city, ownership: ['central'], lat: 19.0225, lng: 72.8735 },
  { id: 'KE_205', slum: 'Gundavali', village: 'Gundavali', ward: 'K/E', taluka: 'Andheri', ...suburban, ownership: ['state'], lat: 19.1172, lng: 72.8545 },
  { id: 'FS_018', slum: 'Parel and Shivedi', village: 'Parel And Shivedi', ward: 'F/S', taluka: 'Mumbai City', ...city, ownership: ['municipal'], lat: 19.0012, lng: 72.8452 },
  { id: 'FS_024', slum: 'Parel and Shivedi', village: 'Parel And Shivedi', ward: 'F/S', taluka: 'Mumbai City', ...city, ownership: ['municipal'], lat: 18.9985, lng: 72.8498 },
  { id: 'FS_050', slum: 'Parel and Shivedi', village: 'Parel And Shivedi', ward: 'F/S', taluka: 'Mumbai City', ...city, ownership: ['municipal'], lat: 19.0041, lng: 72.8531 },
  { id: 'FS_052', slum: 'Parel and Shivedi', village: 'Parel And Shivedi', ward: 'F/S', taluka: 'Mumbai City', ...city, ownership: ['state'], lat: 18.9962, lng: 72.8557 },
  { id: 'FS_054', slum: 'Parel and Shivedi', village: 'Parel And Shivedi', ward: 'F/S', taluka: 'Mumbai City', ...city, ownership: ['state'], lat: 19.0003, lng: 72.8583 },
];
