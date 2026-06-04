class CanvasRenderer {
  constructor(canvasId) {
    this.canvas = document.getElementById(canvasId);
    this.ctx = this.canvas.getContext('2d');
    this.width = this.canvas.width;
    this.height = this.canvas.height;
    this.animationFrame = null;
  }

  resize(width, height) {
    this.canvas.width = width;
    this.canvas.height = height;
    this.width = width;
    this.height = height;
  }

  clear() {
    this.ctx.clearRect(0, 0, this.width, this.height);
  }

  drawRoundRect(x, y, width, height, radius) {
    this.ctx.beginPath();
    this.ctx.moveTo(x + radius, y);
    this.ctx.lineTo(x + width - radius, y);
    this.ctx.quadraticCurveTo(x + width, y, x + width, y + radius);
    this.ctx.lineTo(x + width, y + height - radius);
    this.ctx.quadraticCurveTo(x + width, y + height, x + width - radius, y + height);
    this.ctx.lineTo(x + radius, y + height);
    this.ctx.quadraticCurveTo(x, y + height, x, y + height - radius);
    this.ctx.lineTo(x, y + radius);
    this.ctx.quadraticCurveTo(x, y, x + radius, y);
    this.ctx.closePath();
  }

  drawBackground() {
    const gradient = this.ctx.createLinearGradient(0, 0, 0, this.height);
    gradient.addColorStop(0, '#1a1a2e');
    gradient.addColorStop(1, '#16213e');
    this.ctx.fillStyle = gradient;
    this.ctx.fillRect(0, 0, this.width, this.height);

    this.ctx.strokeStyle = 'rgba(255, 255, 255, 0.05)';
    this.ctx.lineWidth = 1;
    for (let i = 0; i < this.width; i += 50) {
      this.ctx.beginPath();
      this.ctx.moveTo(i, 0);
      this.ctx.lineTo(i, this.height);
      this.ctx.stroke();
    }
    for (let i = 0; i < this.height; i += 50) {
      this.ctx.beginPath();
      this.ctx.moveTo(0, i);
      this.ctx.lineTo(this.width, i);
      this.ctx.stroke();
    }

    this.ctx.fillStyle = 'rgba(255, 255, 255, 0.1)';
    this.ctx.fillRect(0, this.height - 80, this.width, 80);
  }

  drawPlayer(player, x, y, isLeft = true) {
    const bodyWidth = 60;
    const bodyHeight = 100;
    const headRadius = 25;

    this.ctx.save();

    if (!isLeft) {
      this.ctx.translate(this.width - x, y);
      this.ctx.scale(-1, 1);
    } else {
      this.ctx.translate(x, y);
    }

    const color = player.color || (isLeft ? '#4fc3f7' : '#ef5350');
    const darkColor = player.darkColor || (isLeft ? '#0288d1' : '#c62828');

    if (player.isAttacking) {
      this.ctx.shadowColor = color;
      this.ctx.shadowBlur = 20;
    }

    if (player.isDefending) {
      this.ctx.strokeStyle = '#ffd54f';
      this.ctx.lineWidth = 3;
      this.ctx.beginPath();
      this.ctx.arc(0, 10, bodyWidth * 1.2, 0, Math.PI * 2);
      this.ctx.stroke();
    }

    this.ctx.fillStyle = color;
    this.drawRoundRect(-bodyWidth / 2, headRadius, bodyWidth, bodyHeight, 10);
    this.ctx.fill();

    this.ctx.fillStyle = darkColor;
    this.ctx.fillRect(-bodyWidth / 2, headRadius + 20, bodyWidth, 5);
    this.ctx.fillRect(-bodyWidth / 2, headRadius + 45, bodyWidth, 5);
    this.ctx.fillRect(-bodyWidth / 2, headRadius + 70, bodyWidth, 5);

    this.ctx.fillStyle = '#ffccbc';
    this.ctx.beginPath();
    this.ctx.arc(0, 0, headRadius, 0, Math.PI * 2);
    this.ctx.fill();

    this.ctx.fillStyle = '#333';
    this.ctx.beginPath();
    this.ctx.arc(-8, -5, 4, 0, Math.PI * 2);
    this.ctx.arc(8, -5, 4, 0, Math.PI * 2);
    this.ctx.fill();

    if (player.isAttacking) {
      this.ctx.strokeStyle = '#333';
      this.ctx.lineWidth = 2;
      this.ctx.beginPath();
      this.ctx.arc(0, 8, 8, 0, Math.PI);
      this.ctx.stroke();
    } else {
      this.ctx.strokeStyle = '#333';
      this.ctx.lineWidth = 2;
      this.ctx.beginPath();
      this.ctx.moveTo(-6, 8);
      this.ctx.lineTo(6, 8);
      this.ctx.stroke();
    }

    if (player.isAttacking) {
      this.ctx.fillStyle = darkColor;
      this.ctx.beginPath();
      this.ctx.moveTo(bodyWidth / 2, headRadius + 30);
      this.ctx.lineTo(bodyWidth / 2 + 50, headRadius + 20);
      this.ctx.lineTo(bodyWidth / 2 + 50, headRadius + 40);
      this.ctx.closePath();
      this.ctx.fill();
    }

    const legOffset = Math.sin(Date.now() / 200) * 5;
    this.ctx.fillStyle = darkColor;
    this.ctx.fillRect(-25, headRadius + bodyHeight, 20, 30 + legOffset);
    this.ctx.fillRect(5, headRadius + bodyHeight, 20, 30 - legOffset);

    this.ctx.shadowBlur = 0;
    this.ctx.restore();

    this.drawPlayerName(player.name, isLeft ? x : this.width - x, y - headRadius - 30, color);
    this.drawHealthBar(player.hp, player.maxHp, isLeft ? x : this.width - x, y - headRadius - 15);
  }

  drawPlayerName(name, x, y, color) {
    this.ctx.font = 'bold 16px Arial';
    this.ctx.textAlign = 'center';
    this.ctx.fillStyle = color;
    this.ctx.fillText(name, x, y);
  }

  drawHealthBar(hp, maxHp, x, y) {
    const barWidth = 80;
    const barHeight = 8;
    const hpPercent = Math.max(0, hp / maxHp);

    this.ctx.fillStyle = '#333';
    this.ctx.fillRect(x - barWidth / 2, y, barWidth, barHeight);

    const hpColor = hpPercent > 0.5 ? '#4caf50' : hpPercent > 0.25 ? '#ff9800' : '#f44336';
    this.ctx.fillStyle = hpColor;
    this.ctx.fillRect(x - barWidth / 2, y, barWidth * hpPercent, barHeight);

    this.ctx.strokeStyle = '#fff';
    this.ctx.lineWidth = 1;
    this.ctx.strokeRect(x - barWidth / 2, y, barWidth, barHeight);

    this.ctx.font = '12px Arial';
    this.ctx.fillStyle = '#fff';
    this.ctx.textAlign = 'center';
    this.ctx.fillText(`${Math.ceil(hp)}/${maxHp}`, x, y + barHeight + 14);
  }

  drawDamageNumber(damage, x, y, isCritical = false) {
    const animation = {
      alpha: 1,
      y: y,
      scale: isCritical ? 1.5 : 1
    };

    const animate = () => {
      this.ctx.globalAlpha = animation.alpha;
      this.ctx.font = `bold ${20 * animation.scale}px Arial`;
      this.ctx.textAlign = 'center';
      this.ctx.fillStyle = isCritical ? '#ff5722' : '#ffeb3b';
      this.ctx.strokeStyle = '#000';
      this.ctx.lineWidth = 3;
      this.ctx.strokeText(`-${damage}`, x, animation.y);
      this.ctx.fillText(`-${damage}`, x, animation.y);
      this.ctx.globalAlpha = 1;

      animation.alpha -= 0.02;
      animation.y -= 2;
      animation.scale += 0.01;

      if (animation.alpha > 0) {
        requestAnimationFrame(animate);
      }
    };

    animate();
  }

  drawActionEffect(action, x, y) {
    const colors = {
      attack: '#ef5350',
      defend: '#4fc3f7',
      skill: '#ab47bc'
    };

    const color = colors[action] || '#fff';
    const maxRadius = 60;
    let radius = 10;
    let alpha = 1;

    const animate = () => {
      this.ctx.globalAlpha = alpha;
      this.ctx.strokeStyle = color;
      this.ctx.lineWidth = 3;
      this.ctx.beginPath();
      this.ctx.arc(x, y, radius, 0, Math.PI * 2);
      this.ctx.stroke();

      this.ctx.fillStyle = color;
      this.ctx.beginPath();
      for (let i = 0; i < 8; i++) {
        const angle = (i / 8) * Math.PI * 2;
        const px = x + Math.cos(angle) * radius * 0.8;
        const py = y + Math.sin(angle) * radius * 0.8;
        this.ctx.arc(px, py, 5, 0, Math.PI * 2);
      }
      this.ctx.fill();
      this.ctx.globalAlpha = 1;

      radius += 3;
      alpha -= 0.05;

      if (radius < maxRadius && alpha > 0) {
        requestAnimationFrame(animate);
      }
    };

    animate();
  }

  drawFrameInfo(frameNum, totalFrames, timestamp) {
    this.ctx.font = '14px Consolas';
    this.ctx.textAlign = 'left';
    this.ctx.fillStyle = 'rgba(255, 255, 255, 0.8)';
    this.ctx.fillText(`帧: ${frameNum} / ${totalFrames}`, 10, 25);
    this.ctx.fillText(`时间: ${new Date(timestamp).toLocaleTimeString()}`, 10, 45);
  }

  drawActionText(text, color = '#fff') {
    this.ctx.font = 'bold 24px Arial';
    this.ctx.textAlign = 'center';
    this.ctx.fillStyle = color;
    this.ctx.strokeStyle = '#000';
    this.ctx.lineWidth = 4;
    this.ctx.strokeText(text, this.width / 2, 80);
    this.ctx.fillText(text, this.width / 2, 80);
  }

  render(gameState) {
    this.clear();
    this.drawBackground();

    if (gameState.player1) {
      this.drawPlayer(gameState.player1, 150, 180, true);
    }

    if (gameState.player2) {
      this.drawPlayer(gameState.player2, 150, 180, false);
    }

    if (gameState.frameInfo) {
      this.drawFrameInfo(
        gameState.frameInfo.current,
        gameState.frameInfo.total,
        gameState.frameInfo.timestamp
      );
    }

    if (gameState.actionText) {
      this.drawActionText(gameState.actionText.text, gameState.actionText.color);
    }
  }
}

window.CanvasRenderer = CanvasRenderer;
