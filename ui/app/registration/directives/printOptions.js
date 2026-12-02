'use strict';

angular.module('bahmni.registration')
    .directive('printOptions', ['$http', '$q', '$stateParams', '$bahmniCookieStore', '$rootScope', 'registrationCardPrinter', 'spinner', 'appService', '$filter',
        function ($http, $q, $stateParams, $bahmniCookieStore, $rootScope, registrationCardPrinter, spinner, appService, $filter) {
            var controller = function ($scope) {
                var allPrintOptions = appService.getAppDescriptor().getConfigValue("printOptions") || [];
                var withoutShortcutKeys = function (keys) {
                    return _.filter(allPrintOptions, function (option) {
                        return !_.includes(keys, option.shortcutKey);
                    });
                };
                // UHC: by hospital convention the print option with shortcutKey "i" is the IPD admission form and
                // "r" is the reprint ticket. "i" is offered only for Paid/Free/IPD Admission visits and "r" only to
                // users with the "System Developer" role (see VisitController).
                $scope.printOptions = withoutShortcutKeys(["i", "r"]);
                $scope.defaultPrint = $scope.printOptions[0];
                $scope.printOptionsAdmission = withoutShortcutKeys(["r"]);
                $scope.defaultPrintAdmission = $scope.printOptionsAdmission[0];
                $scope.printOptionsForDev = withoutShortcutKeys(["i"]);
                $scope.defaultPrintForDev = $scope.printOptionsForDev[0];
                $scope.printOptionsAdmissionForDev = allPrintOptions;
                $scope.defaultPrintAdmissionForDev = allPrintOptions[0];

                // UHC: when the "opdRoom" config is present, tickets can be printed only after a consultation room
                // of the login location's kind (emergency / OPD) has been saved. Without that config the print
                // options are always shown, as in upstream Bahmni.
                var opdRoomConfig = appService.getAppDescriptor().getConfigValue("opdRoom");
                $scope.showPrintOptions = function () {
                    return !opdRoomConfig || !!$scope.emergencyTicketButton || !!$scope.opdTicketButton;
                };
                $scope.isAdmissionPrintAllowed = function () {
                    return !!($scope.admissionFromAccess && $scope.admissionFromAccess[0] && $scope.admissionFromAccess[0].uuid);
                };

                var isQueueManagementEnabled = function () {
                    var queueManagement = appService.getAppDescriptor().getConfigValue("queueManagement");
                    return !!(queueManagement && queueManagement.willUse === true);
                };
                var isEmergencyLocation = function () {
                    var location = $bahmniCookieStore.get(Bahmni.Common.Constants.locationCookieName);
                    return !!(location && location.name && _.includes(location.name.toLowerCase(), 'emergency'));
                };

                var REST = Bahmni.Common.Constants.RESTWS_V1;
                // All of the lookups below only decorate the printed ticket. They are silent: a failure never
                // raises the error banner and never stops the print.
                var silentGet = function (url, params) {
                    return $http.get(url, {params: params, withCredentials: true, silentError: true});
                };
                var followLink = function (resource) {
                    var uri = resource && resource.links && resource.links[0] && resource.links[0].uri;
                    var path = uri && uri.split('/openmrs')[1];
                    return path ? silentGet('/openmrs' + path) : $q.reject();
                };
                var firstResult = function (response) {
                    var results = response.data && response.data.results;
                    return results && results.length > 0 ? results[0] : $q.reject();
                };

                var getAge = function (dateString) {
                    var today = new Date();
                    var birthDate = new Date(dateString);
                    var by = birthDate.getFullYear(), bm = birthDate.getMonth(), bd = birthDate.getDate();
                    var ty = today.getFullYear(), tm = today.getMonth(), td = today.getDate();
                    if (td < bd) {
                        tm = tm - 1;
                        if (tm < 0) {
                            ty = ty - 1;
                            tm = 11;
                        }
                        td = td + new Date(ty, tm + 1, 0).getDate();
                    }
                    if (tm < bm) {
                        ty = ty - 1;
                        tm = tm + 12;
                    }
                    var years = ty - by, months = tm - bm, days = td - bd;
                    var result = '';
                    if (years > 0) {
                        result += years + ' Y ';
                    } else {
                        if (months > 0) {
                            result += months + ' M ';
                        }
                        if (days > 0) {
                            result += days + ' D';
                        }
                    }
                    return result;
                };

                // Token serial from the hospital-only "queuemanagement" module: only when queueManagement.willUse is true.
                var loadSerial = function (printData) {
                    var identifier = $scope.patient && $scope.patient.primaryIdentifier && $scope.patient.primaryIdentifier.identifier;
                    if (!isQueueManagementEnabled() || !identifier) {
                        return;
                    }
                    silentGet('/openmrs/module/queuemanagement/getToken.form', {
                        identifier: identifier,
                        dateCreated: new Date().toISOString().split("T")[0]
                    }).then(function (response) {
                        printData.serial = response.data && response.data.token;
                    }).catch(angular.noop);
                };

                var loadDiagnosis = function (printData, patientUuid) {
                    silentGet(REST + '/visit', {
                        latest: true,
                        patient: patientUuid,
                        v: "custom:(uuid,visitType,startDatetime,stopDatetime,location,encounters:(uuid))"
                    }).then(firstResult).then(function (visit) {
                        return silentGet(REST + '/bahmnicore/diagnosis/search', {patientUuid: patientUuid, visitUuid: visit.uuid});
                    }).then(function (response) {
                        printData.diagnosis = response.data;
                    }).catch(angular.noop);
                };

                var loadTemporaryCategoryNotes = function (printData, patientUuid) {
                    silentGet(REST + '/obs', {patient: patientUuid, concept: "Temporary Category"})
                        .then(firstResult).then(followLink).then(function (response) {
                            printData.temporaryCategoryNotes = response.data.comment;
                        }).catch(angular.noop);
                };

                var loadDispositionProvider = function (printData, patientUuid) {
                    silentGet(REST + '/obs', {limit: 1, concepts: "Disposition", patient: patientUuid})
                        .then(firstResult).then(followLink).then(function (response) {
                            return followLink(response.data.encounter);
                        }).then(function (response) {
                            return followLink(response.data.encounterProviders && response.data.encounterProviders[0]);
                        }).then(function (response) {
                            var provider = response.data.provider;
                            followLink(provider).then(function (response) {
                                printData.providerName = response.data.person && response.data.person.display;
                            }).catch(angular.noop);
                            // "bahmni.sqlGet.providerDesignation2" is a hospital-defined SQL global property; absent elsewhere
                            return silentGet(REST + '/bahmnicore/sql', {
                                q: "bahmni.sqlGet.providerDesignation2",
                                v: "full",
                                providerUuid: provider && provider.uuid
                            });
                        }).then(function (response) {
                            _.each(response.data, function (row) {
                                if (row.name == 'Designation') {
                                    printData.providerDesignation = row.value_reference;
                                }
                            });
                        }).catch(angular.noop);
                };

                var loadPrintingUser = function (printData) {
                    var username = $bahmniCookieStore.get(Bahmni.Common.Constants.currentUser);
                    if (!username) {
                        return;
                    }
                    silentGet(REST + '/user', {username: username})
                        .then(firstResult).then(followLink).then(function (response) {
                            printData.user = response.data.person && response.data.person.display;
                        }).catch(angular.noop);
                };

                var loadDispositionNote = function (printData, patientUuid) {
                    silentGet(REST + '/obs', {limit: 1, patient: patientUuid, concept: "Disposition Set"})
                        .then(firstResult).then(followLink).then(function (response) {
                            var members = response.data.groupMembers || [];
                            printData.dispositionSet = _.filter(members, function (member) {
                                return member.concept && member.concept.display === 'Disposition';
                            });
                            printData.dispositionNote = _.filter(members, function (member) {
                                return member.concept && member.concept.display === 'Disposition Note';
                            });
                        }).catch(angular.noop);
                };

                var loadPreviousRoomDate = function (printData, patientUuid) {
                    silentGet(REST + '/obs', {limit: 2, concepts: "Opd Consultation Room", patient: patientUuid})
                        .then(function (response) {
                            var results = (response.data && response.data.results) || [];
                            if (results.length === 1) {
                                printData.previousDate = printData[1] && printData[1].encounterDateTime;
                            } else if (results.length > 1) {
                                return followLink(results[1]).then(function (response) {
                                    printData.previousDate = response.data.obsDatetime;
                                });
                            }
                        }).catch(angular.noop);
                };

                var loadRelationship = function (printData, patientUuid) {
                    printData.relationship = false;
                    silentGet(REST + '/patientprofile/' + patientUuid, {v: "full"}).then(function (response) {
                        var relationship = response.data.relationships && response.data.relationships[0];
                        if (!relationship || !relationship.personA || relationship.personA.uuid !== patientUuid) {
                            return;
                        }
                        printData.relationship = true;
                        printData.relationshipStatus = relationship.display;
                        return silentGet(REST + '/patientprofile/' + relationship.personB.uuid, {v: "full"}).then(function (response) {
                            var mainPatient = response.data;
                            if (!mainPatient || !mainPatient.patient) {
                                return;
                            }
                            printData.mainPatient = mainPatient;
                            printData.mainPatientAge = getAge(mainPatient.patient.person.birthdate);
                            _.each(mainPatient.patient.person.attributes, function (attribute) {
                                var type = attribute.attributeType && attribute.attributeType.display;
                                if (type === "nationalId" && printData.mainPatientNid === undefined) {
                                    printData.mainPatientNid = attribute.value;
                                }
                                if (type === "phoneNumber" && printData.mainPatientPhoneNumber === undefined) {
                                    printData.mainPatientPhoneNumber = attribute.value;
                                }
                            });
                        });
                    }).catch(angular.noop);
                };

                // UHC: the hospital's print templates read a second model, "observations": the visit observations with
                // only the room of the current location kind, plus extra properties (serial, diagnosis, provider, ...)
                // that are filled in asynchronously. The printer waits for pending requests before rendering.
                var buildPrintObservations = function () {
                    var observations = $scope.observations || [];
                    var emergency = isEmergencyLocation();
                    var printData = _.filter(observations, function (observation) {
                        if (observation.conceptNameToDisplay !== 'Opd Consultation Room') {
                            return true;
                        }
                        return _.includes(observation.formFieldPath || '', 'Emergency') === emergency;
                    });
                    printData.room = emergency ? 'emergency' : 'opd';
                    var patientUuid = $stateParams.patientUuid;
                    loadSerial(printData);
                    if (patientUuid) {
                        loadDiagnosis(printData, patientUuid);
                        loadTemporaryCategoryNotes(printData, patientUuid);
                        loadDispositionProvider(printData, patientUuid);
                        loadDispositionNote(printData, patientUuid);
                        loadPreviousRoomDate(printData, patientUuid);
                        loadRelationship(printData, patientUuid);
                    }
                    loadPrintingUser(printData);
                    return printData;
                };

                var mapRegistrationObservations = function () {
                    var obs = {};
                    $scope.observations = $scope.observations || [];
                    var getValue = function (observation) {
                        obs[observation.concept.name] = obs[observation.concept.name] || [];
                        observation.value && obs[observation.concept.name].push(observation.value);
                        observation.groupMembers.forEach(getValue);
                    };

                    $scope.observations.forEach(getValue);
                    return obs;
                };

                $scope.print = function (option) {
                    var location = $rootScope.facilityVisitLocation ? $rootScope.facilityVisitLocation : $rootScope.loggedInLocation;
                    var locationAddress = "";
                    var attributeDisplay = location && location.attributes && location.attributes[0] ? location.attributes[0].display.split(": ") : null;
                    if (attributeDisplay && attributeDisplay[0] === Bahmni.Registration.Constants.certificateHeader) {
                        locationAddress = attributeDisplay[1];
                    }
                    return registrationCardPrinter.print(option.templateUrl, $scope.patient, mapRegistrationObservations(), $scope.encounterDateTime,
                        { "name": location && location.name, "address": locationAddress }, buildPrintObservations());
                };

                $scope.buttonText = function (option, type) {
                    var printHtml = "";
                    var optionValue = option && $filter('titleTranslate')(option);
                    if (type) {
                        printHtml = '<i class="fa fa-print"></i>';
                    }
                    return '<span>' + optionValue + '</span>' + printHtml;
                };
            };

            return {
                restrict: 'A',
                templateUrl: 'views/printOptions.html',
                controller: controller
            };
        }]);
