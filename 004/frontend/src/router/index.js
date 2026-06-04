import { createRouter, createWebHistory } from 'vue-router';
import Home from '../views/Home.vue';
import PDFViewer from '../views/PDFViewer.vue';

const routes = [
  {
    path: '/',
    name: 'Home',
    component: Home
  },
  {
    path: '/pdf/:id',
    name: 'PDFViewer',
    component: PDFViewer
  }
];

const router = createRouter({
  history: createWebHistory(),
  routes
});

export default router;
