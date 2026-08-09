const fs = require('fs');
const path = require('path');

const base64Png = 'iVBORw0KGgoAAAANSUhEUgAAAEAAAABACAYAAACqaXHeAAAABHNCSVQICAgIfAhkiAAAAAlwSFlzAAAOxAAADsQBlSsOGwAAADhJREFUeJztwQENAAAAwqD3T20PBxAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAuBqY4AABz8wTsgAAAABJRU5ErkJggg==';
const mediaDir = path.join(__dirname, '..', 'media');
if (!fs.existsSync(mediaDir)) {
  fs.mkdirSync(mediaDir, { recursive: true });
}
fs.writeFileSync(path.join(mediaDir, 'icon.png'), Buffer.from(base64Png, 'base64'));
console.log('Icon created at media/icon.png');
