var net = require('net');
var request = require('request');

var urlJeedom = '';
var gwAddress = '';
var gateway = '';
var type = '';
var log = '';
var localTime = false;		// heure envoyée aux noeuds : locale ou UTC
var multiGateway = false;	// mode serveur : distinguer les passerelles par leur adresse IP

process.env.NODE_TLS_REJECT_UNAUTHORIZED = "0";

process.argv.forEach(function(val, index, array) {
	switch ( index ) {
		case 2 : urlJeedom = val; break;
		case 3 : gateway = val; break;
		case 4 : gwAddress = val; break;
		case 5 : type = val; break;
		case 6 : log = val; break;
		case 7 : localTime = (val == 'local'); break;
		case 8 : multiGateway = (val == 'multi'); break;
	}
});

urlJeedom = urlJeedom + '&gateway=' + gateway;

const BROADCAST_ADDRESS				= 255;
const NODE_SENSOR_ID				= 255;

const C_PRESENTATION				= 0;
const C_SET							= 1;
const C_REQ							= 2;
const C_INTERNAL					= 3;
const C_STREAM						= 4;

const I_BATTERY_LEVEL				= 0;
const I_TIME						= 1;
const I_VERSION						= 2;
const I_ID_REQUEST					= 3;
const I_ID_RESPONSE					= 4;
const I_INCLUSION_MODE				= 5;
const I_CONFIG						= 6;
const I_PING						= 7;
const I_PING_ACK					= 8;
const I_LOG_MESSAGE					= 9;
const I_CHILDREN					= 10;
const I_SKETCH_NAME					= 11;
const I_SKETCH_VERSION				= 12;
const I_REBOOT						= 13;

function logDebug(msg) {
	if (log == 'debug') {
		console.debug((new Date()) + " [DEBUG] " + msg);
	}
}

function logInfo(msg) {
	if (log == 'debug' || log == 'info') {
		console.log((new Date()) + " [INFO] " + msg);
	}
}

function logWarning(msg) {
	if (log == 'debug' || log == 'info' || log == 'warning') {
		console.log((new Date()) + " [WARNING] " + msg);
	}
}

function logError(msg) {
	if (log == 'debug' || log == 'info' || log == 'warning' || log == 'error') {
		console.log((new Date()) + " [ERROR] " + msg);
	}
}

function encode(destination, sensor, command, acknowledge, type, payload) {
	var msg = destination.toString(10) + ";" + sensor.toString(10) + ";" + command.toString(10) + ";" + acknowledge.toString(10) + ";" + type.toString(10) + ";";
	if (command == 4) {
		for (var i = 0; i < payload.length; i++) {
			if (payload[i] < 16)
			msg += "0";
			msg += payload[i].toString(16);
		}
	} else {
		msg += payload;
	}
	msg += '\n';
	return msg.toString();
}

function connectJeedom(messagetype, sender, sensor, type, payload) {
	jeeApi = urlJeedom + "&messagetype="+messagetype.toString()+"&sender="+sender.toString()+"&sensor=" + sensor.toString() +"&type=" + type.toString() + "&payload="+encodeURIComponent(payload);
	logDebug(jeeApi.replace(/apikey=[^&]*/, 'apikey=***'));
	request(jeeApi, function (error, response, body) {
		if (!error && response.statusCode == 200) {
			logDebug("Return OK from Jeedom");
		} else{
			logError("connectJeedom jeeApi: \'" + jeeApi.replace(/apikey=[^&]*/, 'apikey=***') + "\', error: " + error + ", statusCode: " + (response ? response.statusCode : "-"));
		}
	});
}

function sendTime(destination, sensor, gw) {
	var now = new Date();
	var payload = Math.floor(now.getTime() / 1000) - (localTime ? now.getTimezoneOffset() * 60 : 0);
	var td = encode(destination, sensor, C_INTERNAL, "0", I_TIME, payload);
	logInfo('-> ' + td.toString());
	gw.write(td);
}

function sendConfig(destination, gw) {
	var td = encode(destination, NODE_SENSOR_ID, C_INTERNAL, "0", I_CONFIG, "M");
	logInfo('-> ' + td.toString());
	gw.write(td);
}

function rfReceived(data, gw, prefix) {
	if ((data != null) && (data != "")) {
		// decoding message
		var datas = data.toString().split(";");
		var sender = +datas[0];
		var node = (prefix || '') + sender; // identifiant pour Jeedom
		var sensor = +datas[1];
		var command = +datas[2];
		var ack = +datas[3];
		var type = +datas[4];
		var rawpayload="";
		if (datas[5]) {
			rawpayload = datas[5].trim();
		}
		var payload;
		if (command == C_STREAM) {
			payload = [];
			for (var i = 0; i < rawpayload.length; i+=2)
			payload.push(parseInt(rawpayload.substring(i, i + 2), 16));
		} else {
			payload = rawpayload;
		}
		// decision on appropriate response
		switch (command) {
			case C_PRESENTATION:
				if (sensor == NODE_SENSOR_ID)
					//	saveProtocol(sender, payload); //arduino ou arduino relay
					;
				else
					connectJeedom('saveSensor', node, sensor, type, payload);
				//connectJeedom('saveLibVersion', node, sensor, type, payload);
				break;
			case C_SET:
				connectJeedom('saveValue', node, sensor, type, payload);
				break;
			case C_REQ:
				connectJeedom('getValue', node, sensor, type, payload);
				break;
			case C_INTERNAL:
				switch (type) {
					case I_BATTERY_LEVEL:
						connectJeedom('saveBatteryLevel', node, sensor, type, payload);
						break;
					case I_TIME:
						sendTime(sender, sensor, gw);
						break;
					case I_VERSION:
						connectJeedom('saveLibVersion', node, sensor, type, payload);
						break;
					case I_ID_REQUEST:
						connectJeedom('getNextSensorId', node, sensor, type, payload);
						break;
					case I_ID_RESPONSE:
						break;
					case I_INCLUSION_MODE:
						break;
					case I_CONFIG:
						sendConfig(sender, gw);
						break;
					case I_PING:
						break;
					case I_PING_ACK:
						break;
					case I_LOG_MESSAGE:
						break;
					case I_CHILDREN:
						break;
					case I_SKETCH_NAME:
						connectJeedom('saveSketchName', node, sensor, type, payload);
						break;
					case I_SKETCH_VERSION:
						connectJeedom('saveSketchVersion', node, sensor, type, payload);
						break;
					case I_REBOOT:
						break;
				}
				break;
			case C_STREAM:
/*				switch (type) {
					case ST_FIRMWARE_CONFIG_REQUEST:
						break;
					case ST_FIRMWARE_CONFIG_RESPONSE:
						break;
					case ST_FIRMWARE_REQUEST:
						break;
					case ST_FIRMWARE_RESPONSE:
						break;
					case ST_SOUND:
						break;
					case ST_IMAGE:
					break;
				}
*/			break;
		}
	}
}

logInfo("Jeedom url : " + urlJeedom.replace(/apikey=[^&]*/, 'apikey=***') + ", gwAddress : " + gwAddress);

const API_PORT = 8019;
const RECONNECT_MIN = 5000;
const RECONNECT_MAX = 60000;
var reconnectDelay = RECONNECT_MIN;
var currentGw = null;	// passerelle connectée
var clients = {};		// mode serveur avec plusieurs passerelles : adresse IP => connexion

// Ordres de Jeedom => passerelle. Ouvert une seule fois, même si la passerelle se reconnecte
function launchApiServer() {
	var server = net.createServer(function(c) {
		c.on('error', function(e) {
			logError("Server disconnected " + e);
		});
		c.on('data', function(data) {
			logInfo("-> " + data);
			var message = data.toString();
			var gw = currentGw;
			// « 192.168.1.5-0;1;1;... » : noeud 0 de la passerelle 192.168.1.5
			var multi = message.match(/^([0-9a-fA-F.:]+)-(\d+;.*)$/s);
			if (multi) {
				gw = clients[multi[1]];
				message = multi[2];
			}
			if (!gw || gw.destroyed) {
				logError("Ordre non transmis, passerelle non connectée : " + data);
				return;
			}
			gw.write(message + '\n');
		});
	});
	server.on('error', function(e) {
		logError("Port " + API_PORT + " indisponible : " + e);
		process.exit(1);
	});
	server.listen(API_PORT, function() {
		logInfo("- Server bound on " + API_PORT);
	});
}

function gatewayConnected(gw, label) {
	logInfo("- Connected to gateway " + label);
	currentGw = gw;
	reconnectDelay = RECONNECT_MIN;
	connectJeedom('saveGateway', 0, 0, 0, 1);
}

function gatewayLost(gw) {
	if (currentGw === gw) {
		currentGw = null;
		logInfo("- Disconnected from gateway");
		connectJeedom('saveGateway', 0, 0, 0, 0);
	}
}

// Passerelle série ou réseau : nouvel essai après 5 s, puis de plus en plus espacé jusqu'à 1 min
function reconnectLater(gw) {
	gatewayLost(gw);
	logWarning('Nouvelle tentative de connexion à la gateway dans ' + reconnectDelay / 1000 + ' s');
	setTimeout(launchGateway, reconnectDelay);
	reconnectDelay = Math.min(reconnectDelay * 2, RECONNECT_MAX);
}

function readGateway(gw, prefix) {
	var buffer = '';
	gw.on('data', function(rd) {
		buffer += rd.toString();
		var lines = buffer.split('\n');
		buffer = lines.pop();
		lines.forEach(function(line) {
			line = line.trim();
			logInfo('<- ' + (prefix || '') + line);
			rfReceived(line, gw, prefix);
		});
	});
}

function launchSerial() {
	const { SerialPort } = require('serialport');
	var gw = new SerialPort({ path: gwAddress, baudRate: 115200, autoOpen: false });
	readGateway(gw);
	gw.on('error', function(err) {
		logError('Gateway: ' + err);
	});
	gw.on('close', function() {
		reconnectLater(gw);
	});
	gw.open(function(err) {
		if (err) {
			logError('Gateway: ' + err);
			reconnectLater(gw);
		} else {
			gatewayConnected(gw, gwAddress);
		}
	});
}

function launchClient() {
	var address = gwAddress.split(':');
	var gw = net.connect({ port: address[1], host: address[0] });
	gw.setEncoding('ascii');
	gw.setKeepAlive(true, 60000);
	readGateway(gw);
	gw.on('connect', function() {
		gatewayConnected(gw, gwAddress);
	});
	gw.on('error', function(err) {
		logError('Gateway: ' + err);
	});
	gw.on('close', function() {
		reconnectLater(gw);
	});
}

function launchServer() {
	var port = gwAddress.split(':').pop();
	var server = net.createServer(function(gw) {
		var ip = gw.remoteAddress.replace(/^::ffff:/, '');
		gw.setEncoding('ascii');
		gw.setKeepAlive(true, 60000);
		if (multiGateway && clients[ip]) {
			clients[ip].destroy();
		}
		clients[ip] = gw;
		readGateway(gw, multiGateway ? ip + '-' : '');
		gatewayConnected(gw, ip);
		gw.on('error', function(err) {
			logError('Gateway ' + ip + ': ' + err);
		});
		gw.on('close', function() {
			if (clients[ip] === gw) {
				delete clients[ip];
			}
			if (multiGateway && currentGw === gw && Object.keys(clients).length > 0) {
				logInfo('- Gateway ' + ip + ' disconnected');
				currentGw = Object.values(clients)[0];
			} else {
				gatewayLost(gw);
			}
		});
	});
	server.on('error', function(e) {
		logError("Port " + port + " indisponible : " + e);
		process.exit(1);
	});
	server.listen(port, function() {
		logInfo("- Server bound on " + port);
	});
}

function launchGateway() {
	if (type == 'serial') {
		launchSerial();
	} else {
		launchClient();
	}
}

launchApiServer();
connectJeedom('saveGateway', 0, 0, 0, 0);
if (type == 'networkServer') {
	launchServer();
} else {
	launchGateway();
}

process.on('uncaughtException', function ( err ) {
  logError('An uncaughtException was found, the program will end');
  logError(err.stack);
  process.exit(1);
});
