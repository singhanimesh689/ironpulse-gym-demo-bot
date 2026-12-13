// Seed specs for the FICTIONAL demo members. Everything date-related is an offset from "today", so
// lib/members.js can rebuild fresh data at every start/reset and the demo never looks stale.
// Names are invented first names + a fake initial; no phone numbers, no real people.

// Workout templates: week[0] = Monday ... week[6] = Sunday. Exercises are [name, sets, reps].
const WORKOUTS = {
  ppl5: {
    name: '5-day push / pull / legs / upper / lower',
    week: [
      { title: 'Push (chest, shoulders, triceps)', exercises: [['Barbell bench press', 4, '6-8'], ['Incline dumbbell press', 3, '8-10'], ['Seated dumbbell shoulder press', 3, '8-10'], ['Lateral raises', 3, '12-15'], ['Rope triceps pushdown', 3, '10-12']] },
      { title: 'Pull (back, biceps)', exercises: [['Lat pulldown', 4, '8-10'], ['Seated cable row', 3, '10'], ['Single-arm dumbbell row', 3, '10 each'], ['Face pulls', 3, '15'], ['Dumbbell biceps curl', 3, '10-12']] },
      { title: 'Legs', exercises: [['Back squat', 4, '6-8'], ['Romanian deadlift', 3, '8-10'], ['Leg press', 3, '10-12'], ['Walking lunges', 3, '10 each'], ['Standing calf raises', 4, '15']] },
      { title: 'Upper body', exercises: [['Overhead press', 4, '6-8'], ['Pull-ups (assisted if needed)', 3, '6-8'], ['Dumbbell bench press', 3, '10'], ['Chest-supported row', 3, '10'], ['Hammer curls', 3, '12']] },
      { title: 'Lower body', exercises: [['Deadlift', 3, '5'], ['Bulgarian split squat', 3, '8 each'], ['Leg curl', 3, '12'], ['Hip thrust', 3, '10'], ['Plank', 3, '45 sec']] },
      { title: 'Rest day', exercises: [] },
      { title: 'Rest day', exercises: [] },
    ],
  },
  fb3: {
    name: '3-day full body',
    week: [
      { title: 'Full body A', exercises: [['Goblet squat', 3, '10'], ['Dumbbell bench press', 3, '10'], ['Lat pulldown', 3, '10'], ['Plank', 3, '30 sec']] },
      { title: 'Rest day', exercises: [] },
      { title: 'Full body B', exercises: [['Leg press', 3, '12'], ['Seated row', 3, '10'], ['Dumbbell shoulder press', 3, '10'], ['Glute bridge', 3, '12']] },
      { title: 'Rest day', exercises: [] },
      { title: 'Full body A', exercises: [['Goblet squat', 3, '10'], ['Push-ups', 3, '8-12'], ['Lat pulldown', 3, '10'], ['Dead bug', 3, '10 each']] },
      { title: 'Rest day (light walk)', exercises: [] },
      { title: 'Rest day', exercises: [] },
    ],
  },
  ul4: {
    name: '4-day upper / lower strength',
    week: [
      { title: 'Upper - heavy', exercises: [['Bench press', 5, '5'], ['Barbell row', 5, '5'], ['Overhead press', 3, '5'], ['Weighted pull-ups', 3, '5']] },
      { title: 'Lower - heavy', exercises: [['Back squat', 5, '5'], ['Deadlift', 3, '3'], ['Walking lunges', 3, '8 each'], ['Hanging knee raises', 3, '12']] },
      { title: 'Rest day', exercises: [] },
      { title: 'Upper - volume', exercises: [['Incline bench press', 4, '8'], ['Lat pulldown', 4, '10'], ['Dumbbell shoulder press', 3, '10'], ['Dips', 3, '8-10']] },
      { title: 'Lower - volume', exercises: [['Front squat', 4, '6'], ['Romanian deadlift', 4, '8'], ['Leg press', 3, '12'], ['Farmer carry', 3, '30 m']] },
      { title: 'Rest day (mobility)', exercises: [] },
      { title: 'Rest day', exercises: [] },
    ],
  },
  fl4: {
    name: '4-day fat-loss circuits',
    week: [
      { title: 'Full-body circuit', exercises: [['Kettlebell swings', 4, '15'], ['Goblet squat', 4, '12'], ['Push-ups', 4, '10'], ['Rowing machine', 4, '250 m']] },
      { title: 'Cardio + core', exercises: [['Incline treadmill walk', 1, '25 min'], ['Plank', 3, '40 sec'], ['Bicycle crunches', 3, '20'], ['Mountain climbers', 3, '30 sec']] },
      { title: 'Rest day (8k steps)', exercises: [] },
      { title: 'Strength circuit', exercises: [['Dumbbell deadlift', 4, '12'], ['Lat pulldown', 4, '12'], ['Step-ups', 3, '10 each'], ['Dumbbell shoulder press', 3, '12']] },
      { title: 'Rest day (8k steps)', exercises: [] },
      { title: 'HIIT + core', exercises: [['Assault bike sprints', 8, '20 sec on / 40 off'], ['Battle ropes', 4, '30 sec'], ['Russian twists', 3, '20'], ['Box step-ups', 3, '12 each']] },
      { title: 'Rest day', exercises: [] },
    ],
  },
};

// Meal options per menu ("lean" for fat loss / general fitness, "build" for muscle gain / strength).
// share = fraction of daily kcal for that meal.
const MENUS = {
  lean: [
    { name: 'Breakfast', time: '7:30 AM', share: 0.25, veg: 'Moong dal chilla (2) + curd', nonVeg: '3 egg-white omelette + 1 multigrain toast' },
    { name: 'Mid-morning', time: '11:00 AM', share: 0.1, veg: '1 fruit + 10 almonds', nonVeg: '1 fruit + 10 almonds' },
    { name: 'Lunch', time: '1:30 PM', share: 0.3, veg: '2 phulka + dal + sabzi + salad', nonVeg: '2 phulka + chicken curry (low oil) + salad' },
    { name: 'Evening snack', time: '5:00 PM', share: 0.1, veg: 'Roasted chana + green tea', nonVeg: 'Boiled eggs (2) + green tea' },
    { name: 'Dinner', time: '8:30 PM', share: 0.25, veg: 'Paneer bhurji (100 g) + sauteed veggies', nonVeg: 'Grilled fish + sauteed veggies' },
  ],
  build: [
    { name: 'Breakfast', time: '7:30 AM', share: 0.25, veg: 'Oats with milk, banana and peanut butter', nonVeg: '4-egg omelette + 2 toast + banana' },
    { name: 'Post-workout', time: '10:30 AM', share: 0.15, veg: 'Paneer sandwich + milk', nonVeg: 'Chicken sandwich + milk' },
    { name: 'Lunch', time: '1:30 PM', share: 0.3, veg: 'Rice + rajma + curd + salad', nonVeg: 'Rice + chicken curry + curd + salad' },
    { name: 'Evening snack', time: '5:00 PM', share: 0.1, veg: 'Sprouts chaat + buttermilk', nonVeg: 'Egg bhurji (2) + buttermilk' },
    { name: 'Dinner', time: '8:30 PM', share: 0.2, veg: '3 roti + soya chunk curry + sabzi', nonVeg: '3 roti + fish or chicken + sabzi' },
  ],
};

// Macro split (% of kcal) and diet notes per goal type.
const GOALS = {
  'fat loss': { menu: 'lean', split: [30, 40, 30], note: 'Small calorie deficit. Keep protein high, limit fried snacks and sugary chai.' },
  'muscle gain': { menu: 'build', split: [25, 50, 25], note: 'Small calorie surplus. Protein at every meal; do not skip the post-workout meal.' },
  strength: { menu: 'build', split: [28, 47, 25], note: 'Eat enough carbs on heavy days; sleep 7-8 hours for recovery.' },
  'general fitness': { menu: 'lean', split: [22, 53, 25], note: 'Balanced home food. Aim for 5 servings of fruit and vegetables a day.' },
};

// Member specs. Offsets are days before today. Attendance:
//   streak      = consecutive days ending today (or yesterday if streakEndsYesterday)
//   pattern     = 7 chars Mon..Sun, '1' = usually visits that weekday (used before the streak / up to lastVisit)
//   lastVisit   = days since the most recent visit (for lapsed members)
const MEMBERS = [
  // m1 is the headline demo member: "log weight 78" -> "-1.6 kg vs last, 4 kg to go"; not checked in yet today
  // (13-day streak ending yesterday), so a demo "check in" -> "14-day streak".
  { id: 'm1', name: 'Rahul K.', plan: 'Annual', joinedDaysAgo: 210, feeDueInDays: 155, lastPaidDaysAgo: 210, kcal: 2000, diet: 'nonVeg',
    goal: { type: 'fat loss', start: 86, current: 79.6, goal: 74, targetInDays: 70, weeklyTarget: 5 }, workout: 'ppl5',
    attendance: { streak: 13, streakEndsYesterday: true, pattern: '1111100' }, weighIns: 12, measurements: { waist: [98, 91], chest: [104, 100], arms: [34, 33.5] } },
  { id: 'm2', name: 'Priya S.', plan: 'Half-yearly', joinedDaysAgo: 120, feeDueInDays: 4, lastPaidDaysAgo: 178, kcal: 1600, diet: 'veg',
    goal: { type: 'fat loss', start: 72, current: 66.2, goal: 62, targetInDays: 70, weeklyTarget: 4 }, workout: 'fl4',
    attendance: { streak: 11, streakEndsYesterday: true, pattern: '1101010' }, weighIns: 12, measurements: { waist: [86, 79], chest: [94, 90], arms: [29, 27.5] } },
  { id: 'm3', name: 'Arjun M.', plan: 'Quarterly', joinedDaysAgo: 95, feeDueInDays: 0, lastPaidDaysAgo: 90, kcal: 2900, diet: 'nonVeg',
    goal: { type: 'strength', start: 80, current: 81, goal: 82, targetInDays: 60, weeklyTarget: 4 }, workout: 'ul4',
    attendance: { pattern: '1101100', lastVisit: 1 }, weighIns: 10, measurements: { waist: [84, 84], chest: [100, 102], arms: [35, 36] } },
  { id: 'm4', name: 'Sneha R.', plan: 'Monthly', joinedDaysAgo: 75, feeDueInDays: -6, lastPaidDaysAgo: 36, kcal: 1500, diet: 'veg',
    goal: { type: 'fat loss', start: 78, current: 74.8, goal: 68, targetInDays: 120, weeklyTarget: 4 }, workout: 'fl4',
    attendance: { pattern: '1101010', lastVisit: 9 }, weighIns: 9, measurements: { waist: [92, 88], chest: [98, 96], arms: [31, 30] } },
  { id: 'm5', name: 'Vikram T.', plan: 'Monthly', joinedDaysAgo: 160, feeDueInDays: -15, lastPaidDaysAgo: 45, kcal: 2200, diet: 'nonVeg',
    goal: { type: 'general fitness', start: 85, current: 84, goal: 80, targetInDays: 100, weeklyTarget: 3 }, workout: 'fb3',
    attendance: { pattern: '1010100', lastVisit: 13 }, weighIns: 10, measurements: { waist: [96, 95], chest: [104, 104], arms: [34, 34] } },
  { id: 'm6', name: 'Ananya P.', plan: 'Quarterly', joinedDaysAgo: 150, feeDueInDays: 40, lastPaidDaysAgo: 50, kcal: 1700, diet: 'veg',
    goal: { type: 'fat loss', start: 64, current: 58.4, goal: 58, targetInDays: 20, weeklyTarget: 4 }, workout: 'fl4',
    attendance: { pattern: '1101011', lastVisit: 0 }, weighIns: 12, measurements: { waist: [78, 70], chest: [88, 84], arms: [27, 25.5] } },
  { id: 'm7', name: 'Karthik N.', plan: 'Monthly', joinedDaysAgo: 3, feeDueInDays: 27, lastPaidDaysAgo: 3, kcal: 2600, diet: 'nonVeg',
    goal: { type: 'muscle gain', start: 62, current: 62, goal: 68, targetInDays: 180, weeklyTarget: 3 }, workout: 'fb3',
    attendance: { pattern: '0000000', visits: [3, 1] }, weighIns: 1, measurements: { waist: [76, 76], chest: [86, 86], arms: [28, 28] } },
  { id: 'm8', name: 'Aditya V.', plan: 'Half-yearly', joinedDaysAgo: 240, feeDueInDays: 65, lastPaidDaysAgo: 115, kcal: 2700, diet: 'veg',
    goal: { type: 'muscle gain', start: 68, current: 71.5, goal: 75, targetInDays: 90, weeklyTarget: 5 }, workout: 'ppl5',
    attendance: { pattern: '1111100', lastVisit: 2 }, weighIns: 11, measurements: { waist: [80, 81], chest: [92, 97], arms: [31, 33.5] } },
];

// Small fixed wobble for weigh-ins so the chart is not a straight line (endpoints stay exact).
const WOBBLE = [0, 0.4, -0.2, 0.3, -0.3, 0.2, 0.5, -0.1, 0.3, -0.2, 0.1, 0];

module.exports = { WORKOUTS, MENUS, GOALS, MEMBERS, WOBBLE };
