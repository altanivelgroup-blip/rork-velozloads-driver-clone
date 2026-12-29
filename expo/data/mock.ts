export type OperationalStatus = 'En Route' | 'Pickup' | 'Delivered' | 'Emergency' | 'Attention';

export const tripSteps = ['Load Accepted', 'En Route To Pickup', 'Arrived At Pickup', 'Pickup Complete', 'In Transit', 'Arrived At Delivery', 'Delivered', 'Completed'];

export const inspectionTruck = ['Tires', 'Lights', 'Brakes', 'Mirrors', 'Leaks', 'Windshield'];
export const inspectionTrailer = ['Straps', 'Bearings', 'Ramps', 'Brakes', 'Tires', 'Winch', 'Lights'];
