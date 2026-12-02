#!/usr/bin/env bash
# Endurecimiento de un servidor Ubuntu 24.04 recién creado.
# Se ejecuta UNA vez, como root, antes de desplegar nada.
#
#   ssh root@IP 'bash -s' < setup-servidor.sh
set -euo pipefail

USUARIO="${1:-enguardia}"

echo "▸ Actualizando el sistema"
apt-get update -qq && apt-get upgrade -y -qq

echo "▸ Parches de seguridad automáticos"
apt-get install -y -qq unattended-upgrades
dpkg-reconfigure -f noninteractive unattended-upgrades

echo "▸ Usuario de despliegue sin privilegios de sesión root"
id -u "$USUARIO" >/dev/null 2>&1 || adduser --disabled-password --gecos "" "$USUARIO"
usermod -aG sudo,docker "$USUARIO" 2>/dev/null || true
mkdir -p /home/$USUARIO/.ssh
cp /root/.ssh/authorized_keys /home/$USUARIO/.ssh/ 2>/dev/null || true
chown -R "$USUARIO:$USUARIO" /home/$USUARIO/.ssh
chmod 700 /home/$USUARIO/.ssh

echo "▸ SSH: solo llaves, sin root, sin contraseñas"
cat > /etc/ssh/sshd_config.d/99-enguardia.conf <<'SSH'
PermitRootLogin no
PasswordAuthentication no
KbdInteractiveAuthentication no
MaxAuthTries 3
AllowTcpForwarding no
SSH
systemctl reload ssh

echo "▸ Cortafuegos: solo 22, 80 y 443"
apt-get install -y -qq ufw
ufw default deny incoming
ufw default allow outgoing
ufw allow 22/tcp
ufw allow 80/tcp
ufw allow 443/tcp
ufw --force enable

# Oracle Cloud: sus imágenes de Ubuntu traen reglas de iptables propias que
# rechazan todo salvo SSH, por encima de ufw. Se abren 80 y 443 también ahí.
# (Además hay que abrirlos en la "Security List" de la red, desde la consola web.)
if [ -f /etc/iptables/rules.v4 ]; then
  iptables -I INPUT 6 -m state --state NEW -p tcp --dport 80 -j ACCEPT
  iptables -I INPUT 6 -m state --state NEW -p tcp --dport 443 -j ACCEPT
  netfilter-persistent save
fi

echo "▸ fail2ban contra fuerza bruta en SSH"
apt-get install -y -qq fail2ban
systemctl enable --now fail2ban

echo "▸ Docker"
curl -fsSL https://get.docker.com | sh
systemctl enable --now docker
usermod -aG docker "$USUARIO"

echo "▸ Swap de 2 GB (evita que el OOM killer mate a PostgreSQL en un pico)"
if [ ! -f /swapfile ]; then
  fallocate -l 2G /swapfile && chmod 600 /swapfile && mkswap /swapfile && swapon /swapfile
  echo '/swapfile none swap sw 0 0' >> /etc/fstab
  sysctl -w vm.swappiness=10
fi

echo "▸ Zona horaria de Chile (las alertas se calculan sobre la fecha local)"
timedatectl set-timezone America/Santiago

echo
echo "Listo. Entra como: ssh $USUARIO@$(hostname -I | awk '{print $1}')"
echo "Comprueba que puedes antes de cerrar esta sesión: el acceso root queda cerrado."
