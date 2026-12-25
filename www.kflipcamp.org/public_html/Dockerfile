FROM node:22-alpine
COPY package*.json ./
RUN npm ci

COPY . .
CMD [ "npm", "run", "start" ]
