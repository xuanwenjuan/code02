class UIController {
    constructor(app) {
        this.app = app;
        this.brushMode = 'raise';
        this.waterEnabled = true;
        this.erosionEnabled = true;
        this.visualizationMode = 'humidity';
        this.init();
    }

    init() {
        this.setupBrushControls();
        this.setupParameterControls();
        this.setupWaterControls();
        this.setupErosionControls();
        this.setupExportControls();
    }

    setupBrushControls() {
        const btnRaise = document.getElementById('btnRaise');
        const btnLower = document.getElementById('btnLower');
        const btnSmooth = document.getElementById('btnSmooth');
        const btnReset = document.getElementById('btnReset');

        btnRaise.addEventListener('click', () => {
            this.setBrushMode('raise');
            btnRaise.classList.add('active');
            btnLower.classList.remove('active');
            btnSmooth.classList.remove('active');
        });

        btnLower.addEventListener('click', () => {
            this.setBrushMode('lower');
            btnRaise.classList.remove('active');
            btnLower.classList.add('active');
            btnSmooth.classList.remove('active');
        });

        btnSmooth.addEventListener('click', () => {
            this.setBrushMode('smooth');
            btnRaise.classList.remove('active');
            btnLower.classList.remove('active');
            btnSmooth.classList.add('active');
        });

        btnReset.addEventListener('click', () => {
            if (confirm('确定要重置地形吗？所有雕刻将丢失。')) {
                this.app.terrainSystem.resetTerrain();
            }
        });
    }

    setupParameterControls() {
        const brushRadius = document.getElementById('brushRadius');
        const brushRadiusValue = document.getElementById('brushRadiusValue');
        const brushStrength = document.getElementById('brushStrength');
        const brushStrengthValue = document.getElementById('brushStrengthValue');
        const brushFalloff = document.getElementById('brushFalloff');
        const brushFalloffValue = document.getElementById('brushFalloffValue');

        brushRadius.addEventListener('input', (e) => {
            const value = parseFloat(e.target.value);
            brushRadiusValue.textContent = value;
            this.app.terrainSystem.brushRadius = value;
            this.app.updateBrushIndicator();
        });

        brushStrength.addEventListener('input', (e) => {
            const value = parseFloat(e.target.value);
            brushStrengthValue.textContent = value.toFixed(1);
            this.app.terrainSystem.brushStrength = value;
        });

        brushFalloff.addEventListener('input', (e) => {
            const value = parseFloat(e.target.value);
            brushFalloffValue.textContent = value.toFixed(2);
            this.app.terrainSystem.brushFalloff = value;
        });
    }

    setupWaterControls() {
        const toggleWater = document.getElementById('toggleWater');
        const particleCount = document.getElementById('particleCount');
        const particleCountValue = document.getElementById('particleCountValue');
        const waterSpeed = document.getElementById('waterSpeed');
        const waterSpeedValue = document.getElementById('waterSpeedValue');
        const slopeInfluence = document.getElementById('slopeInfluence');
        const slopeInfluenceValue = document.getElementById('slopeInfluenceValue');
        const evaporation = document.getElementById('evaporation');
        const evaporationValue = document.getElementById('evaporationValue');
        const btnAddWater = document.getElementById('btnAddWater');
        const btnClearWater = document.getElementById('btnClearWater');

        toggleWater.addEventListener('click', () => {
            this.waterEnabled = !this.waterEnabled;
            toggleWater.classList.toggle('active', this.waterEnabled);
            this.app.waterSim.enabled = this.waterEnabled;
            document.getElementById('statusWater').textContent = this.waterEnabled ? '运行中' : '已暂停';
        });

        particleCount.addEventListener('change', (e) => {
            const value = parseInt(e.target.value);
            particleCountValue.textContent = value;
            this.app.waterSim.setParticleCount(value);
        });

        waterSpeed.addEventListener('input', (e) => {
            const value = parseFloat(e.target.value);
            waterSpeedValue.textContent = value.toFixed(1);
            this.app.waterSim.speed = value;
        });

        slopeInfluence.addEventListener('input', (e) => {
            const value = parseFloat(e.target.value);
            slopeInfluenceValue.textContent = value.toFixed(2);
            this.app.waterSim.slopeInfluence = value;
        });

        evaporation.addEventListener('input', (e) => {
            const value = parseFloat(e.target.value);
            evaporationValue.textContent = value.toFixed(3);
            this.app.waterSim.evaporation = value;
        });

        btnAddWater.addEventListener('click', () => {
            this.app.waterSim.addWater(1000);
        });

        btnClearWater.addEventListener('click', () => {
            if (confirm('确定要清空所有水粒子吗？')) {
                this.app.waterSim.clearWater();
            }
        });
    }

    setupErosionControls() {
        const toggleErosion = document.getElementById('toggleErosion');
        const visNormal = document.getElementById('visNormal');
        const visHumidity = document.getElementById('visHumidity');
        const visWater = document.getElementById('visWater');
        const visSediment = document.getElementById('visSediment');
        
        const erosionRate = document.getElementById('erosionRate');
        const erosionRateValue = document.getElementById('erosionRateValue');
        const depositionRate = document.getElementById('depositionRate');
        const depositionRateValue = document.getElementById('depositionRateValue');
        const sedimentCapacity = document.getElementById('sedimentCapacity');
        const sedimentCapacityValue = document.getElementById('sedimentCapacityValue');
        const rainRate = document.getElementById('rainRate');
        const rainRateValue = document.getElementById('rainRateValue');
        const infiltrationRate = document.getElementById('infiltrationRate');
        const infiltrationRateValue = document.getElementById('infiltrationRateValue');
        
        const btnHeavyRain = document.getElementById('btnHeavyRain');
        const btnStopRain = document.getElementById('btnStopRain');
        const btnResetErosion = document.getElementById('btnResetErosion');
        const btnExportErosion = document.getElementById('btnExportErosion');

        toggleErosion.addEventListener('click', () => {
            this.erosionEnabled = !this.erosionEnabled;
            toggleErosion.classList.toggle('active', this.erosionEnabled);
            if (this.app.erosionSim) {
                this.app.erosionSim.enabled = this.erosionEnabled;
            }
            document.getElementById('statusErosion').textContent = 
                this.erosionEnabled ? '运行中' : '已暂停';
        });

        const setVisMode = (mode) => {
            this.visualizationMode = mode;
            visNormal.classList.toggle('active', mode === 'normal');
            visHumidity.classList.toggle('active', mode === 'humidity');
            visWater.classList.toggle('active', mode === 'water');
            visSediment.classList.toggle('active', mode === 'sediment');
            
            if (this.app.erosionSim) {
                this.app.erosionSim.setVisualizationMode(mode);
            }
        };

        visNormal.addEventListener('click', () => setVisMode('normal'));
        visHumidity.addEventListener('click', () => setVisMode('humidity'));
        visWater.addEventListener('click', () => setVisMode('water'));
        visSediment.addEventListener('click', () => setVisMode('sediment'));

        erosionRate.addEventListener('input', (e) => {
            const value = parseFloat(e.target.value);
            erosionRateValue.textContent = value.toFixed(2);
            if (this.app.erosionSim) {
                this.app.erosionSim.erosionRate = value;
            }
        });

        depositionRate.addEventListener('input', (e) => {
            const value = parseFloat(e.target.value);
            depositionRateValue.textContent = value.toFixed(2);
            if (this.app.erosionSim) {
                this.app.erosionSim.depositionRate = value;
            }
        });

        sedimentCapacity.addEventListener('input', (e) => {
            const value = parseFloat(e.target.value);
            sedimentCapacityValue.textContent = value.toFixed(1);
            if (this.app.erosionSim) {
                this.app.erosionSim.sedimentCapacity = value;
            }
        });

        rainRate.addEventListener('input', (e) => {
            const value = parseFloat(e.target.value);
            rainRateValue.textContent = value.toFixed(3);
            if (this.app.erosionSim) {
                this.app.erosionSim.rainRate = value;
            }
        });

        infiltrationRate.addEventListener('input', (e) => {
            const value = parseFloat(e.target.value);
            infiltrationRateValue.textContent = value.toFixed(2);
            if (this.app.erosionSim) {
                this.app.erosionSim.infiltrationRate = value;
            }
        });

        btnHeavyRain.addEventListener('click', () => {
            if (this.app.erosionSim) {
                this.app.erosionSim.addRain(3);
                rainRate.value = 0.15;
                rainRateValue.textContent = '0.150';
            }
            this.showNotification('暴雨模式已启动！', 'warning');
        });

        btnStopRain.addEventListener('click', () => {
            if (this.app.erosionSim) {
                this.app.erosionSim.stopRain();
                rainRate.value = 0.01;
                rainRateValue.textContent = '0.010';
            }
            this.showNotification('降雨已停止', 'info');
        });

        btnResetErosion.addEventListener('click', () => {
            if (confirm('确定要重置侵蚀模拟吗？所有侵蚀数据将丢失。')) {
                if (this.app.erosionSim) {
                    this.app.erosionSim.resetErosion();
                }
                this.showNotification('侵蚀模拟已重置', 'info');
            }
        });

        btnExportErosion.addEventListener('click', () => {
            const filename = document.getElementById('exportFilename').value || 'erosion_data';
            if (this.app.erosionSim) {
                this.app.erosionSim.exportErosionCSV(filename);
                this.showNotification('侵蚀数据导出中...', 'success');
            }
        });
    }

    setupExportControls() {
        const btnExportOBJ = document.getElementById('btnExportOBJ');
        const btnExportCSV = document.getElementById('btnExportCSV');

        btnExportOBJ.addEventListener('click', async () => {
            const filename = document.getElementById('exportFilename').value || 'terrain';
            btnExportOBJ.disabled = true;
            btnExportOBJ.textContent = '导出中...';
            
            try {
                if (this.app.useServerExport) {
                    const result = await Exporters.exportToOBJ(this.app.terrainSystem, filename);
                    alert(`OBJ导出成功！\n文件名: ${result.filename}\n大小: ${(result.size / 1024).toFixed(2)} KB\n\n文件已保存到服务器 exports 目录。`);
                } else {
                    Exporters.downloadOBJ(this.app.terrainSystem, filename);
                    alert('OBJ文件已开始下载！');
                }
            } catch (e) {
                console.error('OBJ export failed:', e);
                Exporters.downloadOBJ(this.app.terrainSystem, filename);
                alert('服务器导出失败，已改用浏览器直接下载。');
            } finally {
                btnExportOBJ.disabled = false;
                btnExportOBJ.textContent = '导出 OBJ';
            }
        });

        btnExportCSV.addEventListener('click', async () => {
            const filename = document.getElementById('exportFilename').value || 'water_flow';
            btnExportCSV.disabled = true;
            btnExportCSV.textContent = '导出中...';
            
            try {
                if (this.app.useServerExport) {
                    const result = await Exporters.exportToCSV(this.app.waterSim, filename);
                    alert(`CSV导出成功！\n文件名: ${result.filename}\n大小: ${(result.size / 1024).toFixed(2)} KB\n\n文件已保存到服务器 exports 目录。`);
                } else {
                    Exporters.downloadCSV(this.app.waterSim, filename);
                    alert('CSV文件已开始下载！');
                }
            } catch (e) {
                console.error('CSV export failed:', e);
                Exporters.downloadCSV(this.app.waterSim, filename);
                alert('服务器导出失败，已改用浏览器直接下载。');
            } finally {
                btnExportCSV.disabled = false;
                btnExportCSV.textContent = '导出 CSV';
            }
        });
    }

    setBrushMode(mode) {
        this.brushMode = mode;
        this.app.terrainSystem.brushMode = mode;
        
        const modeNames = {
            'raise': '升高',
            'lower': '降低',
            'smooth': '平滑'
        };
        document.getElementById('statusMode').textContent = modeNames[mode] || mode;
        
        this.app.updateBrushIndicator();
    }

    updateStats(fps) {
        document.getElementById('fpsStat').textContent = Math.round(fps);
        
        if (this.app.terrainSystem) {
            document.getElementById('vertexStat').textContent = 
                this.app.terrainSystem.getVertexCount().toLocaleString();
        }
        
        if (this.app.waterSim) {
            document.getElementById('particleStat').textContent = 
                this.app.waterSim.getActiveParticleCount().toLocaleString();
        }
        
        const computeStat = document.getElementById('computeStat');
        const gpuEnabled = this.app.terrainSystem && this.app.terrainSystem.useComputeShader;
        computeStat.textContent = gpuEnabled ? 'GPU' : 'CPU';
        computeStat.style.color = gpuEnabled ? '#66bb6a' : '#ffca28';
        
        if (this.app.erosionSim) {
            const stats = this.app.erosionSim.computeStats();
            
            document.getElementById('erosionStat').textContent = stats.erosionEnergy.toFixed(1);
            document.getElementById('depositStat').textContent = stats.totalSediment.toFixed(0);
            document.getElementById('waterVolStat').textContent = stats.totalWater.toFixed(0);
            document.getElementById('sedimentStat').textContent = stats.totalSediment.toFixed(0);
        }
    }

    updateBrushPosition(position) {
        if (position) {
            document.getElementById('statusPosition').textContent = 
                `(${position.x.toFixed(1)}, ${position.y.toFixed(1)}, ${position.z.toFixed(1)})`;
        } else {
            document.getElementById('statusPosition').textContent = '(-, -, -)';
        }
    }

    hideLoading() {
        const overlay = document.getElementById('loadingOverlay');
        overlay.style.opacity = '0';
        overlay.style.transition = 'opacity 0.5s';
        setTimeout(() => {
            overlay.style.display = 'none';
        }, 500);
    }

    updateLoadingText(text, subtext) {
        if (text) {
            document.querySelector('.loading-text').textContent = text;
        }
        if (subtext) {
            document.getElementById('loadingSubtext').textContent = subtext;
        }
    }

    showNotification(message, type = 'info') {
        const colors = {
            'info': '#64b5f6',
            'success': '#66bb6a',
            'warning': '#ffca28',
            'error': '#ef5350'
        };
        
        const notification = document.createElement('div');
        notification.style.cssText = `
            position: fixed;
            top: 20px;
            right: 20px;
            background: rgba(15, 15, 35, 0.95);
            backdrop-filter: blur(10px);
            border: 1px solid ${colors[type]};
            border-radius: 8px;
            padding: 12px 20px;
            color: #fff;
            font-size: 13px;
            z-index: 200;
            transform: translateX(400px);
            transition: transform 0.3s;
            box-shadow: 0 4px 20px rgba(0,0,0,0.3);
        `;
        notification.textContent = message;
        
        document.body.appendChild(notification);
        
        setTimeout(() => {
            notification.style.transform = 'translateX(0)';
        }, 10);
        
        setTimeout(() => {
            notification.style.transform = 'translateX(400px)';
            setTimeout(() => {
                document.body.removeChild(notification);
            }, 300);
        }, 3000);
    }
}
